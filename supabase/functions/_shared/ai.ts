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

const API = 'https://generativelanguage.googleapis.com/v1beta';
const TIMEOUT_MS = 90_000;
const MAX_RATE_RETRIES = 2;

export type AiErrorCode = 'not_configured' | 'rate_limited' | 'invalid_output' | 'upstream' | 'timeout';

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
};

/** Which env var picks the model for each brain. Unset or empty → GEMINI_TEXT_MODEL. */
export type Brain = 'challenge' | 'code' | 'resume';
const BRAIN_MODEL_ENV: Record<Brain, string | null> = { challenge: null, code: 'GEMINI_MODEL_CODE', resume: 'GEMINI_MODEL_RESUME' };

export function modelFor(brain: Brain | undefined): string | undefined {
  const name = brain ? BRAIN_MODEL_ENV[brain] : null;
  return (name && Deno.env.get(name)?.trim()) || Deno.env.get('GEMINI_TEXT_MODEL')?.trim() || undefined;
}

function config(brain?: Brain) {
  const key = Deno.env.get('GEMINI_API_KEY');
  const model = modelFor(brain);
  const thinkingLevel = Deno.env.get('GEMINI_THINKING_LEVEL')?.trim() || null;
  if (!key || !model) throw new AiError('not_configured', 'AI is not configured yet. Ask the Forge10 team.');
  return { key, model, thinkingLevel };
}

const promptCache = new Map<string, string>();
async function loadPrompt(name: string): Promise<string> {
  if (!/^[a-z0-9_-]+$/.test(name)) throw new Error('bad prompt name');
  const cached = promptCache.get(name);
  if (cached) return cached;
  const read = (n: string) => Deno.readTextFile(new URL(`./prompts/${n}.md`, import.meta.url));
  const text = `${await read('_global')}\n\n${await read(name)}`;
  promptCache.set(name, text);
  return text;
}

type GeminiResult = { text: string; inputTokens?: number; outputTokens?: number };

/** One HTTP call to Gemini, with backoff on 429/503 (free tier allows only a few requests a minute). */
async function callGemini(model: string, key: string, body: unknown): Promise<GeminiResult> {
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(`${API}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
    } catch (e) {
      throw (e as Error).name === 'AbortError'
        ? new AiError('timeout', 'The AI took too long to answer. Please try again.')
        : new AiError('upstream', 'Could not reach the AI service. Please try again.');
    } finally {
      clearTimeout(timer);
    }

    if ((res.status === 429 || res.status === 503) && attempt < MAX_RATE_RETRIES) {
      const wait = retryDelayMs(await res.text()) ?? 2 ** attempt * 4000;
      await new Promise((r) => setTimeout(r, Math.min(wait, 30_000)));
      continue;
    }
    if (res.status === 429) {
      const wait = retryDelayMs(await res.text()) ?? 60_000;
      throw new AiError('rate_limited', 'The AI is busy right now (free-tier limit). Please wait a minute and try again.', wait);
    }
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 200).replace(/\s+/g, ' ');
      throw new AiError('upstream', `AI service error ${res.status}: ${detail}`);
    }

    const data = await res.json();
    const parts: Array<{ text?: string; thought?: boolean }> = data?.candidates?.[0]?.content?.parts ?? [];
    const text = parts.filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
    const finish = data?.candidates?.[0]?.finishReason;
    if (!text) throw new AiError('invalid_output', `The AI returned no answer${finish ? ` (${finish})` : ''}.`);
    return {
      text,
      inputTokens: data?.usageMetadata?.promptTokenCount,
      outputTokens: data?.usageMetadata?.candidatesTokenCount,
    };
  }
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
      });
      const parsed = schema.safeParse(JSON.parse(result.text));
      if (parsed.success) {
        await log(opts.logClient, {
          prompt_name: promptName, ref_id: opts.refId, model, latency_ms: Date.now() - started, ok: true,
          input_tokens: result.inputTokens, output_tokens: result.outputTokens,
        });
        return { data: parsed.data, model, version };
      }
      throw new AiError('invalid_output', `Schema validation failed: ${parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError('invalid_output', `Output was not valid JSON: ${(e as Error).message}`);
      await log(opts.logClient, {
        prompt_name: promptName, ref_id: opts.refId, model, latency_ms: Date.now() - started, ok: false,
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

/** Week 3: mint a Gemini Live ephemeral token (POST /v1beta/auth_tokens). Not built yet. */
export function liveToken(_sessionConfig: unknown): Promise<never> {
  return Promise.reject(new AiError('not_configured', 'Voice interviews arrive in Week 3.'));
}
