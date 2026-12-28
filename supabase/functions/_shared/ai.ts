/**
 * AI provider abstraction (spec §2). Everything else calls only generateJSON() and liveToken().
 * Switching to another provider later must touch only this file.
 *
 * Provider: Gemini API, REST generateContent with structured output (responseJsonSchema).
 * Verified 2026-12-19 against the live API: gemini-3.8-flash accepts generationConfig
 * { responseMimeType: 'application/json', responseJsonSchema } on v1beta generateContent.
 * Model IDs come from env (GEMINI_TEXT_MODEL, GEMINI_LIVE_MODEL), never hard-coded.
 */
import type { z } from 'zod';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { toGeminiSchema } from './schemas.ts';
import { AI_FIRST_TEXT_TIMEOUT_MS, AI_MIN_ATTEMPT_MS, AI_PRIMARY_TIMEOUT_MS, aiAttemptTimeoutMs, aiModelForAttempt, aiRetryDelayMs, type AiFailureKind } from './backoff.ts';

const API = 'https://generativelanguage.googleapis.com/v1beta';
const TIMEOUT_MS = 90_000;
const MAX_RATE_RETRIES = 2;

export type AiErrorCode = 'not_configured' | 'rate_limited' | 'invalid_output' | 'upstream' | 'timeout' | 'overloaded';

/** Thrown for any AI failure. `message` is safe to show users; internals stay in ai_logs. */
export class AiError extends Error {
  constructor(public code: AiErrorCode, message: string, public retryAfterMs?: number) {
    super(message);
  }
}

export type GenerateOptions = {
  /** Service-role client used to write ai_logs. */
  logClient: SupabaseClient;
  /** Row this call is about (role id, submission id…), for ai_logs.ref_id. */
  refId?: string;
  /** Lower for judging (screeners), higher for writing (challenge generator). Default 0.7. */
  temperature?: number;
  /** Picks the model: GEMINI_MODEL_CODE / GEMINI_MODEL_RESUME, falling back to GEMINI_TEXT_MODEL. */
  brain?: Brain;
  /**
   * Epoch ms by which the whole call (all attempts) must be done. Turns on in-call retries with
   * backoff for timeouts, network errors, 5xx and short 429s. Leave unset in the jobs worker.
   */
  deadline?: number;
  /** Stream the answer: called with all the raw text so far (starts over if an attempt is retried). */
  onText?: (soFar: string) => void;
};

/** Which env var picks the model for each brain. Unset or empty → GEMINI_TEXT_MODEL. */
export type Brain = 'challenge' | 'code' | 'resume' | 'interview_plan' | 'interview' | 'interview_score' | 'report';
const BRAIN_MODEL_ENV: Record<Brain, string | null> = {
  challenge: null,
  code: 'GEMINI_MODEL_CODE',
  resume: 'GEMINI_MODEL_RESUME',
  interview_plan: 'GEMINI_MODEL_CODE', // reads the code, like the code screener
  interview: 'GEMINI_MODEL_INTERVIEW', // text-mode interviewer
  interview_score: 'GEMINI_MODEL_SCORE',
  report: 'GEMINI_MODEL_REPORT', // Report Writer + builder feedback
};

export function modelFor(brain: Brain | undefined): string | undefined {
  const name = brain ? BRAIN_MODEL_ENV[brain] : null;
  return (name && Deno.env.get(name)?.trim()) || Deno.env.get('GEMINI_TEXT_MODEL')?.trim() || undefined;
}

/** Lighter model used when the main one is overloaded or hangs (interactive calls only). */
function fallbackFor(model: string): string | undefined {
  const m = Deno.env.get('GEMINI_FALLBACK_MODEL')?.trim() || Deno.env.get('GEMINI_MODEL_CODE')?.trim();
  return m && m !== model ? m : undefined;
}

function config(brain?: Brain) {
  const key = Deno.env.get('GEMINI_API_KEY');
  const model = modelFor(brain);
  const thinkingLevel = Deno.env.get('GEMINI_THINKING_LEVEL')?.trim() || null;
  if (!key || !model) throw new AiError('not_configured', 'AI is not configured yet. Ask the Forge10 team.');
  return { key, model, thinkingLevel };
}

const promptCache = new Map<string, string>();
const readPromptFile = async (n: string): Promise<string> => {
  if (!/^[a-z0-9_-]+$/.test(n)) throw new Error('bad prompt name');
  const raw = await Deno.readTextFile(new URL(`./prompts/${n}.md`, import.meta.url));
  // {{include:name}} pulls in another prompt file (one level), e.g. the shared interviewer rules.
  const parts = await Promise.all(
    raw.split(/(\{\{include:[a-z0-9_-]+\}\})/).map((part) => {
      const m = part.match(/^\{\{include:([a-z0-9_-]+)\}\}$/);
      return m ? Deno.readTextFile(new URL(`./prompts/${m[1]}.md`, import.meta.url)) : part;
    }),
  );
  return parts.join('');
};
async function loadPrompt(name: string): Promise<string> {
  const cached = promptCache.get(name);
  if (cached) return cached;
  const text = `${await readPromptFile('_global')}\n\n${await readPromptFile(name)}`;
  promptCache.set(name, text);
  return text;
}

/** A prompt file on its own (no JSON-output global rules), e.g. the voice interviewer's instruction. */
export function promptFile(name: string): Promise<string> {
  return readPromptFile(name);
}

type GeminiResult = { model: string; text: string; inputTokens?: number; outputTokens?: number };

const TIMEOUT_MESSAGE = 'The AI took too long to answer. Please try again.';
const OVERLOADED_MESSAGE = 'The AI model is overloaded right now (high demand at Google). Please try again in a few minutes.';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One HTTP call to Gemini.
 * Without a deadline (jobs worker): 90 s timeout, backoff on 429/503 only — the queue retries the rest.
 * With a deadline (interactive generation): each attempt is capped so a second one still fits, and
 * timeouts, network errors, 5xx and short 429s are retried with backoff until the deadline.
 * Those retries go to the fallback model: an overloaded model rarely recovers within one run.
 */
async function callGemini(mainModel: string, key: string, body: unknown, deadline?: number, onText?: (soFar: string) => void): Promise<GeminiResult> {
  const fallback = deadline === undefined ? undefined : fallbackFor(mainModel);
  // A 503 "high demand" anywhere in the run is the real reason later timeouts happen: say so.
  let overloaded = false;
  const giveUp = (code: 'timeout' | 'upstream', message: string) =>
    overloaded ? new AiError('overloaded', OVERLOADED_MESSAGE) : new AiError(code, message);
  const retryIn = (kind: AiFailureKind, attempt: number, detail: string, retryAfterMs?: number): number | null => {
    const wait = deadline === undefined ? null : aiRetryDelayMs(kind, attempt, Date.now(), deadline, retryAfterMs);
    console.warn(`${aiModelForAttempt(mainModel, fallback, attempt)} ${detail} on attempt ${attempt + 1}; ${wait === null ? 'giving up' : `retrying in ${wait} ms`}`);
    return wait;
  };
  for (let attempt = 0; ; attempt++) {
    const model = aiModelForAttempt(mainModel, fallback, attempt);
    const cap = fallback && attempt === 0 ? (onText ? AI_FIRST_TEXT_TIMEOUT_MS : AI_PRIMARY_TIMEOUT_MS) : undefined;
    const timeoutMs = deadline === undefined ? TIMEOUT_MS : aiAttemptTimeoutMs(Date.now(), deadline, cap);
    if (deadline !== undefined && timeoutMs < AI_MIN_ATTEMPT_MS) throw giveUp('timeout', TIMEOUT_MESSAGE);
    const ctrl = new AbortController();
    let timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res: Response;
    let streamed: StreamedAnswer | undefined;
    try {
      res = await fetch(`${API}/models/${encodeURIComponent(model)}:${onText ? 'streamGenerateContent?alt=sse' : 'generateContent'}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      if (onText && res.ok) {
        // Once text is flowing the attempt may use all the time that is left, not just the first-attempt cap.
        const extend = () => {
          clearTimeout(timer);
          timer = setTimeout(() => ctrl.abort(), Math.max(0, (deadline ?? Date.now() + TIMEOUT_MS) - Date.now()));
        };
        streamed = await readStream(res, onText, extend);
      }
    } catch (e) {
      const kind = (e as Error).name === 'AbortError' ? 'timeout' : 'network';
      const wait = retryIn(kind, attempt, kind === 'timeout' ? `timeout after ${Math.round(timeoutMs / 1000)} s` : 'network error');
      if (wait !== null) {
        await sleep(wait);
        continue;
      }
      throw kind === 'timeout'
        ? giveUp('timeout', TIMEOUT_MESSAGE)
        : giveUp('upstream', 'Could not reach the AI service. Please try again.');
    } finally {
      clearTimeout(timer);
    }

    if (res.status === 429 || res.status >= 500) {
      const text = await res.text();
      const asked = retryDelayMs(text) ?? undefined;
      if (res.status === 503) overloaded = true;
      if (deadline !== undefined) {
        const wait = retryIn(res.status === 429 ? 'rate_limited' : 'server', attempt, `HTTP ${res.status}`, asked);
        if (wait !== null) {
          await sleep(wait);
          continue;
        }
      } else if ((res.status === 429 || res.status === 503) && attempt < MAX_RATE_RETRIES) {
        await sleep(Math.min(asked ?? 2 ** attempt * 4000, 30_000));
        continue;
      }
      if (res.status === 429) {
        throw new AiError('rate_limited', 'The AI is busy right now (free-tier limit). Please wait a minute and try again.', asked ?? 60_000);
      }
      if (res.status === 503) throw new AiError('overloaded', OVERLOADED_MESSAGE);
      throw new AiError('upstream', `AI service error ${res.status}: ${text.slice(0, 200).replace(/\s+/g, ' ')}`);
    }
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 200).replace(/\s+/g, ' ');
      throw new AiError('upstream', `AI service error ${res.status}: ${detail}`);
    }

    const data = streamed ? null : await res.json();
    const text = streamed ? streamed.text : answerText(data);
    const finish = streamed ? streamed.finish : data?.candidates?.[0]?.finishReason;
    const usage = streamed ? streamed.usage : data?.usageMetadata;
    if (!text) throw new AiError('invalid_output', `The AI returned no answer${finish ? ` (${finish})` : ''}.`);
    return {
      model,
      text,
      inputTokens: usage?.promptTokenCount,
      outputTokens: usage?.candidatesTokenCount,
    };
  }
}

type StreamedAnswer = { text: string; finish?: string; usage?: { promptTokenCount?: number; candidatesTokenCount?: number } };

// deno-lint-ignore no-explicit-any
function answerText(data: any): string {
  const parts: Array<{ text?: string; thought?: boolean }> = data?.candidates?.[0]?.content?.parts ?? [];
  return parts.filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
}

/** Server-sent events: one JSON object per `data:` line. A stream cut off early throws, so the attempt is retried. */
async function readStream(res: Response, onText: (soFar: string) => void, onFirstText: () => void): Promise<StreamedAnswer> {
  const out: StreamedAnswer = { text: '' };
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  const take = (line: string) => {
    if (!line.startsWith('data:')) return;
    const data = JSON.parse(line.slice(5));
    const more = answerText(data);
    if (more) {
      if (!out.text) onFirstText();
      out.text += more;
      onText(out.text);
    }
    out.finish = data?.candidates?.[0]?.finishReason ?? out.finish;
    out.usage = data?.usageMetadata ?? out.usage;
  };
  for (;;) {
    const { done, value } = await reader.read();
    buf += value ?? '';
    const lines = buf.split(/\r?\n/);
    buf = done ? '' : lines.pop()!;
    lines.forEach(take);
    if (done) break;
  }
  if (!out.finish) throw new Error('stream ended early');
  return out;
}

/** Gemini 429 bodies carry google.rpc.RetryInfo { retryDelay: "12s" }. */
function retryDelayMs(body: string): number | null {
  const m = body.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  return m ? Math.ceil(Number(m[1]) * 1000) : null;
}

async function log(
  client: SupabaseClient,
  row: { prompt_name: string; ref_id?: string; model: string; input_tokens?: number; output_tokens?: number; latency_ms: number; ok: boolean; error?: string },
) {
  // Logging must never break the request.
  const { error } = await client.from('ai_logs').insert({ ...row, error: row.error?.slice(0, 300) });
  if (error) console.error('ai_logs insert failed:', error.message);
}

/**
 * Run a prompt and return JSON validated by `schema`. On invalid output, retries once with the
 * validation error appended. Every attempt is logged to ai_logs.
 */
export async function generateJSON<T>(
  promptName: string,
  input: unknown,
  schema: z.ZodType<T>,
  opts: GenerateOptions,
): Promise<{ data: T; model: string; version: string }> {
  const { key, model, thinkingLevel } = config(opts.brain);
  const system = await loadPrompt(promptName);
  const version = system.match(/prompt version: ([\w@.-]+)/)?.[1] ?? promptName;
  const responseJsonSchema = toGeminiSchema(schema);

  // Strings are sent as-is (e.g. a pre-formatted repo dump); anything else as pretty JSON.
  const userText = typeof input === 'string' ? input : `Input JSON:\n${JSON.stringify(input, null, 2)}`;
  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [
    { role: 'user', parts: [{ text: userText }] },
  ];

  for (let attempt = 1; attempt <= 2; attempt++) {
    const started = Date.now();
    let result: GeminiResult | undefined;
    try {
      result = await callGemini(model, key, {
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig: {
          responseMimeType: 'application/json',
          responseJsonSchema,
          temperature: opts.temperature ?? 0.7,
          // Optional: e.g. "low" for faster answers (Gemini 3 thinkingLevel). Empty = model default.
          ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
        },
      }, opts.deadline, opts.onText);
      const parsed = schema.safeParse(JSON.parse(result.text));
      if (parsed.success) {
        await log(opts.logClient, {
          prompt_name: promptName, ref_id: opts.refId, model: result.model, latency_ms: Date.now() - started, ok: true,
          input_tokens: result.inputTokens, output_tokens: result.outputTokens,
        });
        return { data: parsed.data, model: result.model, version };
      }
      throw new AiError('invalid_output', `Schema validation failed: ${parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError('invalid_output', `Output was not valid JSON: ${(e as Error).message}`);
      await log(opts.logClient, {
        prompt_name: promptName, ref_id: opts.refId, model: result?.model ?? model, latency_ms: Date.now() - started, ok: false,
        input_tokens: result?.inputTokens, output_tokens: result?.outputTokens, error: `${err.code}: ${err.message}`,
      });
      if (err.code !== 'invalid_output' || attempt === 2) {
        throw err.code === 'invalid_output'
          ? new AiError('invalid_output', 'The AI gave an unusable answer twice. Please try again.')
          : err;
      }
      // Retry once, showing the model its own output and what was wrong with it.
      if (result?.text) contents.push({ role: 'model', parts: [{ text: result.text }] });
      contents.push({ role: 'user', parts: [{ text: `Your previous answer was invalid. ${err.message}\nReturn corrected JSON only.` }] });
    }
  }
  throw new AiError('invalid_output', 'Unreachable');
}

// ── Gemini Live (voice) ──────────────────────────────────────────────────
// Verified 2026-12-19 against the live API: POST /v1beta/auth_tokens with bidiGenerateContentSetup
// locks the whole setup into the token; the browser connects to
// wss://…/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=…
// and a setup it sends cannot override the locked system instruction.
export const LIVE_WS_URL =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';

export type LiveSessionConfig = {
  systemInstruction: string;
  functionDeclarations: unknown[];
  /** Resume a dropped session (handle from sessionResumptionUpdate). */
  resumeHandle?: string;
  /** Voice name for the interviewer, optional. */
  voice?: string;
};

/** Mint a single-use ephemeral token with the whole session setup locked in. The API key never leaves the server. */
export async function liveToken(cfg: LiveSessionConfig): Promise<{ token: string; model: string; wsUrl: string; expiresAt: string }> {
  const key = Deno.env.get('GEMINI_API_KEY');
  const model = Deno.env.get('GEMINI_LIVE_MODEL')?.trim();
  if (!key || !model) throw new AiError('not_configured', 'Voice interviews are not configured yet. Use text mode.');
  const now = Date.now();
  const expiresAt = new Date(now + 30 * 60_000).toISOString();
  const setup = {
    model: `models/${model}`,
    generationConfig: {
      responseModalities: ['AUDIO'],
      ...(cfg.voice ? { speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: cfg.voice } } } } : {}),
    },
    systemInstruction: { parts: [{ text: cfg.systemInstruction }] },
    tools: [{ functionDeclarations: cfg.functionDeclarations }],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    // audio-only sessions stop at 15 min without compression; the interview is 15 min + wrap-up
    contextWindowCompression: { slidingWindow: {} },
    sessionResumption: cfg.resumeHandle ? { handle: cfg.resumeHandle } : {},
  };
  let res: Response;
  try {
    res = await fetch(`${API}/auth_tokens`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        uses: 1,
        expireTime: expiresAt,
        newSessionExpireTime: new Date(now + 2 * 60_000).toISOString(),
        bidiGenerateContentSetup: setup,
      }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new AiError('upstream', 'Could not reach the voice service. Please try again or use text mode.');
  }
  if (res.status === 429) {
    throw new AiError('rate_limited', 'Voice interviews are busy right now (free-tier limit). Please try again later or use text mode.', retryDelayMs(await res.text()) ?? 60_000);
  }
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200).replace(/\s+/g, ' ');
    throw new AiError('upstream', `Voice service error ${res.status}: ${detail}`);
  }
  const body = await res.json();
  if (typeof body?.name !== 'string' || !body.name.startsWith('auth_tokens/')) throw new AiError('upstream', 'Voice service returned no token.');
  return { token: body.name, model, wsUrl: LIVE_WS_URL, expiresAt };
}
