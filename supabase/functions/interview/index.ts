/**
 * interview (spec §8.4): the builder's side of the AI interview. Caller must own the interview.
 *
 * POST { action: 'token', interview_id, resume_handle? }
 *   Voice: mint a single-use Gemini Live token with the whole setup locked in (instruction, tools,
 *   transcription). The API key never reaches the browser. Up to 4 mints (start + 3 reconnects).
 *   → { token, wsUrl, model, total_questions, question_number }
 *
 * POST { action: 'turn', interview_id, message?, event?: 'start' | 'silence' | 'retry' }
 *   Text: the server stores the candidate's message, asks the interviewer brain for the next turn,
 *   stores that too and returns it. The browser never writes text-mode transcript turns.
 *   → { message, question_number, done, question? }
 */
import '@supabase/functions-js/edge-runtime.d.ts';
import { withSupabase } from '@supabase/server';
import { z } from 'zod';
import { AiError, generateJSON, liveToken, promptFile } from '../_shared/ai.ts';
import { InterviewTurnOutput } from '../_shared/schemas.ts';
import { fail, json } from '../_shared/cors.ts';
import { identityFor } from '../_shared/identity.ts';
import { leaksIdentity, redactIdentity } from '../_shared/redact.ts';
import {
  INTERVIEW_MINUTES,
  interviewerContext,
  type InterviewPlan,
  neutraliseAppMarkers,
  redactTranscript,
  transcriptText,
  type Turn,
} from '../_shared/interview.ts';

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('token'), interview_id: z.uuid(), resume_handle: z.string().max(2000).optional() }),
  z.object({
    action: z.literal('turn'),
    interview_id: z.uuid(),
    message: z.string().max(4000).optional(),
    event: z.enum(['start', 'silence', 'retry']).optional(),
  }),
]);

const MAX_TOKEN_MINTS = 4;
const MAX_CANDIDATE_TURNS = 24;
const HARD_STOP_MIN = 20;

const LIVE_TOOLS = [
  {
    name: 'mark_question',
    description: 'Call this every time you ask a MAIN question, with its number (1-based). The app then shows that code to the candidate.',
    parameters: { type: 'OBJECT', properties: { number: { type: 'INTEGER', description: 'Main question number' } }, required: ['number'] },
  },
  {
    name: 'end_interview',
    description: 'Call this after your closing words, when the interview is over.',
    parameters: { type: 'OBJECT', properties: {} },
  },
];

type Row = {
  id: string;
  status: string;
  mode: 'voice' | 'text';
  started_at: string | null;
  plan: InterviewPlan | null;
  transcript: Turn[];
  turn_seq: number;
  question_number: number;
  token_mints: number;
  submission_id: string;
  submissions: { builder_id: string; challenges: { title: string; brief_md: string; interview_focus: string[] | null } };
};

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') return fail(405, 'method_not_allowed', 'Use POST.');
    const body = Body.safeParse(await req.json().catch(() => null));
    if (!body.success) return fail(400, 'bad_request', 'Invalid request.');
    const b = body.data;

    // Ownership through the caller's own JWT (security-definer helper keyed on auth.uid()).
    const { data: owns, error: ownErr } = await ctx.supabase.rpc('owns_interview', { p_interview_id: b.interview_id });
    if (ownErr) return fail(500, 'db_error', 'Could not load the interview. Please try again.');
    if (!owns) return fail(404, 'not_found', 'Interview not found.');

    const admin = ctx.supabaseAdmin;
    const { data, error } = await admin
      .from('interviews')
      .select(
        'id, status, mode, started_at, plan, transcript, turn_seq, question_number, token_mints, submission_id, submissions(builder_id, challenges(title, brief_md, interview_focus))',
      )
      .eq('id', b.interview_id)
      .maybeSingle();
    if (error || !data) return fail(500, 'db_error', 'Could not load the interview. Please try again.');
    const row = data as unknown as Row;
    if (row.status !== 'in_progress' || !row.started_at) return fail(409, 'not_running', 'This interview is not running.');
    if (!row.plan?.questions?.length) return fail(409, 'not_ready', 'Your interview is still being prepared.');
    const elapsedMs = Date.now() - new Date(row.started_at).getTime();
    if (elapsedMs > HARD_STOP_MIN * 60_000) return fail(409, 'time_over', 'The interview time is over.');

    const identity = await identityFor(admin, row.submissions.builder_id);
    const context = interviewerContext(row.submissions.challenges, row.plan.questions);

    try {
      return b.action === 'token'
        ? await mintToken(admin, row, b.resume_handle, context, identity)
        : await textTurn(admin, row, b.message, b.event, elapsedMs, context, identity);
    } catch (e) {
      if (e instanceof AiError) {
        const status = e.code === 'rate_limited' ? 429 : e.code === 'not_configured' ? 503 : 502;
        return fail(status, e.code, e.message);
      }
      console.error('interview failed:', e instanceof Error ? e.message : 'unknown');
      return fail(500, 'internal', 'Something went wrong. Please try again.');
    }
  }),
};

// deno-lint-ignore no-explicit-any
type Admin = any;

async function mintToken(
  admin: Admin,
  row: Row,
  resumeHandle: string | undefined,
  context: string,
  identity: Parameters<typeof leaksIdentity>[1],
) {
  if (row.mode !== 'voice') return fail(409, 'wrong_mode', 'This interview is in text mode.');
  // Count the mint first (atomic compare-and-set), so parallel calls cannot exceed the cap.
  const { data: bumped } = await admin
    .from('interviews')
    .update({ token_mints: row.token_mints + 1, last_event_at: new Date().toISOString() })
    .eq('id', row.id)
    .eq('token_mints', row.token_mints)
    .lt('token_mints', MAX_TOKEN_MINTS)
    .select('id');
  if (!bumped?.length) {
    return fail(429, 'too_many_reconnects', 'Too many reconnects. Please continue in text mode.');
  }

  let system = `${await promptFile('interviewer-voice')}\n\n${context}`;
  if (row.transcript.length > 0 && !resumeHandle) {
    const q = Math.max(1, row.question_number);
    system +=
      `\n\n## Reconnected\nThe connection dropped and has been restored. Do not greet again. Say "Welcome back" and continue with main question ${q} (call mark_question with ${q}).`;
  }
  if (leaksIdentity(system, identity, { caseSensitiveNames: true })) {
    return fail(500, 'redaction', 'Something went wrong preparing your interview. Please use text mode.');
  }
  const t = await liveToken({ systemInstruction: system, functionDeclarations: LIVE_TOOLS, resumeHandle });
  return json({
    token: t.token,
    wsUrl: t.wsUrl,
    model: t.model,
    total_questions: row.plan!.questions.length,
    question_number: row.question_number,
  });
}

async function textTurn(
  admin: Admin,
  row: Row,
  message: string | undefined,
  event: 'start' | 'silence' | 'retry' | undefined,
  elapsedMs: number,
  context: string,
  identity: Parameters<typeof leaksIdentity>[1],
) {
  if (row.mode !== 'text') return fail(409, 'wrong_mode', 'This interview is in voice mode.');
  const candidateTurns = row.transcript.filter((t) => t.role === 'candidate').length;
  const text = message?.trim() ? neutraliseAppMarkers(message.trim()).slice(0, 2000) : '';
  if (text && candidateTurns >= MAX_CANDIDATE_TURNS) return fail(409, 'too_many_turns', 'That is the end of the interview. Please finish.');
  if (!text && event !== 'start' && event !== 'silence' && event !== 'retry') return fail(400, 'empty', 'Type an answer first.');
  if (event === 'start' && row.transcript.length > 0) {
    // reload / reconnect: hand back the last interviewer message instead of greeting again
    const last = [...row.transcript].reverse().find((t) => t.role === 'interviewer');
    return json({
      message: last?.text ?? '',
      question_number: row.question_number,
      done: false,
      question: questionInfo(row, row.question_number),
      resumed: true,
    });
  }

  // One interviewer call in flight per interview (double-submit, two tabs).
  const now = new Date();
  const { data: locked } = await admin
    .from('interviews')
    .update({ turn_lock_until: new Date(now.getTime() + 120_000).toISOString() })
    .eq('id', row.id)
    .or(`turn_lock_until.is.null,turn_lock_until.lt.${now.toISOString()}`)
    .select('transcript, turn_seq, question_number');
  if (!locked?.length) return fail(429, 'busy', 'Still thinking about your last answer…');
  let transcript: Turn[] = locked[0].transcript ?? [];
  let seq: number = locked[0].turn_seq ?? 0;

  try {
    if (text) {
      transcript = [...transcript, {
        seq: ++seq,
        role: 'candidate',
        text,
        q: row.question_number || null,
        t: elapsedMs,
        at: now.toISOString(),
      }];
      const { error } = await admin.from('interviews').update({ transcript, turn_seq: seq, last_event_at: now.toISOString() }).eq(
        'id',
        row.id,
      );
      if (error) return fail(500, 'db_error', 'Could not save your answer. Please try again.');
    }

    const notes: string[] = [];
    if (event === 'silence') notes.push('[APP] silent');
    if (elapsedMs >= INTERVIEW_MINUTES * 60_000) notes.push('[APP] time is up');
    else if (elapsedMs >= (INTERVIEW_MINUTES - 2) * 60_000) notes.push('[APP] 2 minutes left');

    // The candidate may have typed their name, city, email: redact before the prompt.
    const { turns } = redactTranscript(transcript, identity);
    const prompt = [
      context,
      `## Conversation so far (${Math.floor(elapsedMs / 60_000)} of ${INTERVIEW_MINUTES} minutes used)`,
      turns.length ? transcriptText(turns) : '(empty: start the interview)',
      notes.length ? `## App notes\n${notes.join('\n')}` : '',
      "Write the interviewer's next message.",
    ].filter(Boolean).join('\n\n');
    if (leaksIdentity(prompt, identity)) return fail(500, 'redaction', 'Something went wrong. Please try again.');

    const out = await generateJSON('interview-turn', prompt, InterviewTurnOutput, {
      logClient: admin,
      refId: row.id,
      temperature: 0.5,
      brain: 'interview',
    });
    const total = row.plan!.questions.length;
    const qn = Math.min(Math.max(out.data.question_number, row.question_number), total);
    const reply = redactIdentity(out.data.message, identity).text;
    transcript = [...transcript, {
      seq: ++seq,
      role: 'interviewer',
      text: reply,
      q: qn || null,
      t: Date.now() - new Date(row.started_at!).getTime(),
      at: new Date().toISOString(),
    }];
    const { error } = await admin
      .from('interviews')
      .update({ transcript, turn_seq: seq, question_number: qn, last_event_at: new Date().toISOString() })
      .eq('id', row.id);
    if (error) return fail(500, 'db_error', 'Could not save the interview. Please try again.');

    const done = out.data.done || elapsedMs >= (INTERVIEW_MINUTES + 2) * 60_000;
    if (done) await admin.rpc('finish_interview', { p_interview_id: row.id, p_reason: 'interviewer closed' });
    return json({ message: reply, question_number: qn, done, question: qn > row.question_number ? questionInfo(row, qn) : null });
  } finally {
    await admin.from('interviews').update({ turn_lock_until: null }).eq('id', row.id);
  }
}

function questionInfo(row: Row, n: number) {
  const q = row.plan?.questions[n - 1];
  if (!q) return null;
  return {
    number: n,
    total: row.plan!.questions.length,
    question: q.question,
    file: q.file,
    start_line: q.start_line,
    end_line: q.end_line,
  };
}
