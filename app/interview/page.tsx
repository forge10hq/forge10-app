'use client';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Clock, FileCode2, Headphones, Keyboard, Mic, MicOff, PhoneOff, Send, TriangleAlert } from 'lucide-react';
import { callFunction, friendlyDbError, supabase } from '@/lib/supabase';
import { env } from '@/lib/env';
import { cn, uuidParam } from '@/lib/utils';
import { LiveSession, type ToolCall } from '@/lib/interview/live';
import { Player, startMic, type Mic as MicHandle } from '@/lib/interview/audio';
import { TranscriptBuilder, type LiveTurn } from '@/lib/interview/transcript';
import { newIntegrity, trackFocus, type Integrity } from '@/lib/interview/integrity';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { LivingInterviewer, type Mood } from '@/components/forge/LivingInterviewer';
import { RequireRole } from '@/components/forge/RequireRole';
import { Card, Container, Eyebrow, PageTitle } from '@/components/forge/bits';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/forge/states';

const MINUTES = 15;
const WINDOW_MS = 20 * 60_000; // the server's hard stop: no reconnects after this
const SILENCE_MS = 20_000; // voice: nudge the interviewer after ~20 s of silence
const TEXT_SILENCE_MS = 60_000; // text: reading code and typing takes longer
const SPEECH_LEVEL = 0.06;

type Info = {
  id: string;
  challenge_title: string;
  company_name: string;
  status: 'scheduled' | 'in_progress' | 'completed' | 'abandoned';
  mode: 'voice' | 'text';
  ready: boolean;
  expires_at: string | null;
  started_at: string | null;
  repo_url: string;
  repo_sha: string | null;
  question_number: number;
  planned_questions: number;
  /** last stored transcript turn: a reloaded room continues from here */
  turn_seq: number;
};
type Question = { number: number; total: number; question: string; file: string; start_line: number; end_line: number };
type ShownTurn = { key: string; role: 'interviewer' | 'candidate'; text: string; live?: boolean };

export default function InterviewPage() {
  return (
    <RequireRole roles={['builder']}>
      <Suspense fallback={<Container className="py-8"><PageSkeleton cards={2} /></Container>}>
        <InterviewLoader />
      </Suspense>
    </RequireRole>
  );
}

function InterviewLoader() {
  const id = uuidParam(useSearchParams().get('id'));
  const [state, setState] = useState<{ status: 'loading' | 'error' | 'ready'; info: Info | null }>({ status: 'loading', info: null });

  const load = useCallback(async () => {
    if (!id) return setState({ status: 'ready', info: null });
    const { data, error } = await supabase().rpc('my_interviews');
    if (error) return setState({ status: 'error', info: null });
    setState({ status: 'ready', info: ((data ?? []) as Info[]).find((i) => i.id === id) ?? null });
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);

  if (state.status === 'loading') return <Container className="py-8"><PageSkeleton cards={2} /></Container>;
  if (state.status === 'error') return <Container className="py-8"><ErrorState title="Could not load your interview" onRetry={load} /></Container>;
  if (!state.info) {
    return (
      <Container className="py-8">
        <EmptyState title="Interview not found" body="Open your interview from My applications." action={<Button asChild variant="secondary"><Link href="/builder">My applications</Link></Button>} />
      </Container>
    );
  }
  return <Interview info={state.info} reload={load} />;
}

function Interview({ info, reload }: { info: Info; reload: () => Promise<void> }) {
  const [room, setRoom] = useState<{ mode: 'voice' | 'text'; headphones: boolean } | null>(null);
  const [done, setDone] = useState(false);

  if (done || info.status === 'completed') return <Done />;
  const timeUp = !room && info.status === 'in_progress' && !!info.started_at && new Date(info.started_at).getTime() < new Date().getTime() - WINDOW_MS;
  if (info.status === 'abandoned' || timeUp) return <Ended />;
  if (info.status === 'scheduled' && info.expires_at && new Date(info.expires_at) < new Date()) {
    return <Container className="py-8"><EmptyState title="This invite has expired" body="Ask the Forge10 team if you still want to interview." /></Container>;
  }
  if (!room) return <PreCheck info={info} reload={reload} onStart={setRoom} />;
  return <Room info={info} initial={room} onDone={() => setDone(true)} />;
}

// ── pre-check ────────────────────────────────────────────────────────────
function PreCheck({ info, reload, onStart }: { info: Info; reload: () => Promise<void>; onStart: (r: { mode: 'voice' | 'text'; headphones: boolean }) => void }) {
  const [consent, setConsent] = useState(false);
  const [mode, setMode] = useState<'voice' | 'text'>(info.mode ?? 'voice');
  const [headphones, setHeadphones] = useState(false);
  const [mic, setMic] = useState<{ status: 'idle' | 'testing' | 'ok' | 'denied'; level: number }>({ status: 'idle', level: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const micRef = useRef<MicHandle | null>(null);
  const resumed = info.status === 'in_progress';

  useEffect(() => () => micRef.current?.stop(), []);

  async function testMic() {
    setError(null);
    try {
      micRef.current?.stop();
      setMic({ status: 'testing', level: 0 });
      let heard = false;
      micRef.current = await startMic(
        () => {},
        (level) => {
          if (level > SPEECH_LEVEL) heard = true;
          setMic({ status: heard ? 'ok' : 'testing', level });
        },
      );
    } catch {
      setMic({ status: 'denied', level: 0 });
      setMode('text');
    }
  }

  async function start() {
    setBusy(true);
    setError(null);
    micRef.current?.stop();
    micRef.current = null;
    const { error: e } = await supabase().rpc('start_interview', { p_interview_id: info.id, p_mode: mode, p_consent: consent });
    if (e) {
      setBusy(false);
      setError(friendlyDbError(e));
      return;
    }
    await reload();
    onStart({ mode, headphones });
  }

  if (!info.ready && !resumed) {
    return (
      <Container className="py-8">
        <EmptyState title="Your interview is being prepared" body="We are reading your code to plan the questions. This takes a minute or two." action={<Button variant="secondary" onClick={reload}>Check again</Button>} />
      </Container>
    );
  }

  return (
    <Container className="flex max-w-3xl flex-col gap-6 py-8 sm:py-10">
      <div className="flex flex-col gap-2">
        <Eyebrow>
          {info.company_name} · {info.challenge_title}
        </Eyebrow>
        <PageTitle>{resumed ? 'Continue your interview' : 'Your AI interview'}</PageTitle>
      </div>

      <Card shadow={4} className="flex flex-col gap-4 p-5 sm:p-6">
        <h2 className="m-0 font-display text-[20px] font-extrabold tracking-[-0.02em]">How it works</h2>
        <ul className="m-0 flex flex-col gap-2 pl-5 text-[16px] leading-[1.5] text-body">
          <li>About {MINUTES} minutes, {info.planned_questions || '5–6'} questions about the code you submitted. Your code is shown on screen.</li>
          <li>Answer in English or Hinglish, in your own words. There are no trick questions, and “I don’t know” is a fine answer.</li>
          <li>The interviewer will not tell you if an answer is right, and cannot give hints. That is the same for everyone.</li>
          <li>Used AI for part of your code? That is okay. Just explain what the code does and why.</li>
        </ul>
      </Card>

      <Card shadow={4} className="flex flex-col gap-4 p-5 sm:p-6">
        <h2 className="m-0 font-display text-[20px] font-extrabold tracking-[-0.02em]">Voice or text</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <ModeOption active={mode === 'voice'} disabled={mic.status === 'denied'} onClick={() => setMode('voice')} icon={<Mic className="size-5" aria-hidden="true" />} title="Voice (recommended)" body="Talk with the AI interviewer, like a call." />
          <ModeOption active={mode === 'text'} onClick={() => setMode('text')} icon={<Keyboard className="size-5" aria-hidden="true" />} title="Text" body="Type your answers. Use this if you cannot talk right now." />
        </div>
        {mode === 'voice' && (
          <div className="flex flex-col gap-3 rounded-card border-2 border-hairline p-4">
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="secondary" size="sm" onClick={testMic}>
                <Mic aria-hidden="true" /> {mic.status === 'idle' ? 'Test microphone' : 'Test again'}
              </Button>
              <LevelMeter level={mic.level} />
              {mic.status === 'testing' && <span className="text-[14px] text-muted">Say something…</span>}
              {mic.status === 'ok' && <Badge tone="ok">We can hear you</Badge>}
              {mic.status === 'denied' && <Badge tone="bad">No microphone access</Badge>}
            </div>
            {mic.status === 'denied' && <p className="m-0 text-[14px] text-body">Allow the microphone in your browser settings, or use text mode.</p>}
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
              <input type="checkbox" className="size-5 accent-ember" checked={headphones} onChange={(e) => setHeadphones(e.target.checked)} />
              <Headphones className="size-5 shrink-0" aria-hidden="true" /> I am using headphones (lets you interrupt the interviewer)
            </label>
          </div>
        )}
      </Card>

      <Card shadow={4} className="flex flex-col gap-3 p-5 sm:p-6">
        <h2 className="m-0 font-display text-[20px] font-extrabold tracking-[-0.02em]">Your consent</h2>
        <p className="m-0 text-[15px] leading-[1.55] text-body">
          The interview is transcribed and scored, and a person at Forge10 reviews the result. Your voice is sent to Google’s Gemini AI to run the
          conversation. We store the text transcript, not a recording.{' '}
          {env.aiTier === 'free'
            ? 'During this pilot we use Gemini’s free tier, where Google may use the data to improve its products. Do not share private information. '
            : 'Google does not use it to train its models. '}
          Your name, college, gender and city are never used for scoring.
        </p>
        <label className="flex min-h-11 cursor-pointer items-start gap-3 text-[15px] font-bold">
          <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-ember" checked={consent} onChange={(e) => setConsent(e.target.checked)} />I understand and agree.
        </label>
      </Card>

      {error && (
        <p role="alert" className="m-0 rounded-card border-2 border-line bg-bad p-3 text-[15px]">
          {error}
        </p>
      )}
      <div className="sticky bottom-0 -mx-4 border-t-2 border-line bg-paper px-4 py-3 sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        <Button variant="ember" size="lg" className="w-full sm:w-auto" disabled={!consent || busy || (mode === 'voice' && mic.status === 'denied')} onClick={start}>
          {busy ? 'Starting…' : resumed ? 'Continue interview' : 'Start interview'}
        </Button>
      </div>
    </Container>
  );
}

function ModeOption({ active, disabled, onClick, icon, title, body }: { active: boolean; disabled?: boolean; onClick: () => void; icon: React.ReactNode; title: string; body: string }) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'flex min-h-11 flex-col gap-1 rounded-card border-2 p-4 text-left transition-colors disabled:opacity-50',
        active ? 'border-ember bg-ember/15' : 'border-hairline bg-card hover:border-ink',
      )}
    >
      <span className="flex items-center gap-2 font-bold">
        {icon} {title}
      </span>
      <span className="text-[14px] text-body">{body}</span>
    </button>
  );
}

function LevelMeter({ level }: { level: number }) {
  return (
    <span className="inline-flex h-4 w-28 overflow-hidden rounded-full border-2 border-line bg-card" aria-hidden="true">
      <span className="h-full bg-ember transition-[width] duration-75" style={{ width: `${Math.round(Math.min(1, level) * 100)}%` }} />
    </span>
  );
}

// ── room ─────────────────────────────────────────────────────────────────
type Phase = 'connecting' | 'listening' | 'speaking' | 'thinking' | 'ending' | 'error';

function Room({ info, initial, onDone }: { info: Info; initial: { mode: 'voice' | 'text'; headphones: boolean }; onDone: () => void }) {
  const [mode, setMode] = useState(initial.mode);
  const [question, setQuestion] = useState<Question | null>(null);
  const [turns, setTurns] = useState<ShownTurn[]>([]);
  const [phase, setPhase] = useState<Phase>('connecting');
  const [problem, setProblem] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const integrity = useRef<Integrity>(newIntegrity());
  const [startedAt] = useState(() => (info.started_at ? new Date(info.started_at).getTime() : Date.now()));

  useEffect(() => trackFocus(integrity.current), []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const showQuestion = useCallback(
    async (n: number) => {
      const { data, error } = await supabase().rpc('reveal_question', { p_interview_id: info.id, p_number: n });
      if (!error && data) setQuestion(data as unknown as Question);
    },
    [info.id],
  );

  // reconnect: show the question we were on
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    if (info.question_number > 0) showQuestion(info.question_number);
  }, [info.question_number, showQuestion]);

  const finishRef = useRef<() => Promise<void>>(async () => {});
  const voiceLevelRef = useRef<() => number>(() => 0);
  const readVoice = useCallback(() => voiceLevelRef.current(), []);
  const leftMs = startedAt + MINUTES * 60_000 - now;

  return (
    <div className="flex min-h-[calc(100dvh-8rem)] flex-col">
      <div className="sticky top-0 z-10 border-b-2 border-line bg-paper">
        <Container className="flex items-center justify-between gap-3 py-2">
          <div className="flex min-w-0 items-center gap-3">
            <span className={cn('inline-flex items-center gap-1.5 font-mono text-[15px] font-bold tabular-nums', leftMs < 120_000 && 'text-ember-ink')}>
              <Clock className="size-4" aria-hidden="true" /> {formatLeft(leftMs)}
            </span>
            <Badge tone="ink" className="hidden sm:inline-flex">
              {mode === 'voice' ? 'Voice' : 'Text'}
            </Badge>
            <span className="truncate text-[14px] text-muted">{question ? `Question ${question.number} of ${question.total}` : 'Getting started'}</span>
          </div>
          <Button variant="danger" size="sm" onClick={() => setConfirmEnd(true)} disabled={phase === 'ending'}>
            <PhoneOff aria-hidden="true" /> End
          </Button>
        </Container>
      </div>

      <Container className="grid flex-1 grid-cols-[minmax(0,1fr)] gap-4 py-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.9fr)_minmax(0,0.95fr)] lg:gap-5">
        <div className="order-2 min-w-0 lg:order-1">
          <CodePanel repoUrl={info.repo_url} sha={info.repo_sha} question={question} />
        </div>
        <div className="order-1 flex min-w-0 flex-col gap-4 lg:order-2">
          <QuestionCard question={question} phase={phase} level={level} mode={mode} readVoice={readVoice} />
          {problem && (
            <div role="alert" className="flex flex-col gap-3 rounded-card border-2 border-line bg-warn p-4">
              <p className="m-0 flex items-start gap-2 text-[15px]">
                <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" /> {problem}
              </p>
              {mode === 'voice' && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    integrity.current.mode_switches++;
                    setProblem(null);
                    const { error } = await supabase().rpc('start_interview', { p_interview_id: info.id, p_mode: 'text', p_consent: true });
                    if (error) setProblem(friendlyDbError(error));
                    else setMode('text');
                  }}
                >
                  <Keyboard aria-hidden="true" /> Continue in text
                </Button>
              )}
            </div>
          )}
        </div>
        <div className="order-3 min-w-0">
          {mode === 'voice' ? (
            <VoiceEngine
              key="voice"
              info={info}
              headphones={initial.headphones}
              startedAt={startedAt}
              integrityRef={integrity}
              question={question}
              showQuestion={showQuestion}
              setTurns={setTurns}
              setPhase={setPhase}
              setLevel={setLevel}
              voiceLevelRef={voiceLevelRef}
              setProblem={setProblem}
              finishRef={finishRef}
              onDone={onDone}
            />
          ) : (
            <TextEngine
              key="text"
              info={info}
              startedAt={startedAt}
              integrityRef={integrity}
              setQuestion={setQuestion}
              setPhase={setPhase}
              setProblem={setProblem}
              finishRef={finishRef}
              onDone={onDone}
            />
          )}
          {mode === 'voice' && <TranscriptPanel turns={turns} />}
        </div>
      </Container>

      <Dialog open={confirmEnd} onOpenChange={setConfirmEnd}>
        <DialogContent>
          <DialogTitle>End the interview now?</DialogTitle>
          <DialogDescription>You cannot restart it. Everything you said so far is saved and reviewed.</DialogDescription>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmEnd(false)}>
              Keep going
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                setConfirmEnd(false);
                await finishRef.current();
              }}
            >
              End interview
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function formatLeft(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

const MOOD: Record<Phase, Mood> = { connecting: 'idle', listening: 'listening', speaking: 'speaking', thinking: 'idle', ending: 'idle', error: 'idle' };

function QuestionCard({ question, phase, level, mode, readVoice }: { question: Question | null; phase: Phase; level: number; mode: 'voice' | 'text'; readVoice: () => number }) {
  const label: Record<Phase, string> = {
    connecting: 'Connecting…',
    listening: mode === 'voice' ? 'Your turn: speak any time' : 'Your turn',
    speaking: 'Interviewer is speaking',
    thinking: 'Interviewer is thinking…',
    ending: 'Wrapping up…',
    error: 'Connection problem',
  };
  return (
    <Card shadow={6} className="flex flex-col gap-4 p-5 sm:p-6">
      <LivingInterviewer mood={MOOD[phase]} voiceLevel={readVoice} micLevel={mode === 'voice' ? level : 0} />
      <span className="font-mono text-[12px] font-bold uppercase tracking-[0.06em] text-ember-ink">
        {question ? `Question ${question.number} of ${question.total}` : 'Introduction'}
      </span>
      <AnimatePresence mode="wait">
        <motion.p
          key={question?.number ?? 0}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
          className="m-0 font-display text-[22px] font-extrabold leading-[1.25] tracking-[-0.02em] sm:text-[24px]"
        >
          {question?.question ?? 'The interviewer will introduce the interview, then ask the first question.'}
        </motion.p>
      </AnimatePresence>
      {question && (
        <span className="inline-flex items-center gap-1.5 font-mono text-[13px] text-muted">
          <FileCode2 className="size-4" aria-hidden="true" />
          {question.file} · lines {question.start_line}–{question.end_line}
        </span>
      )}
      <div className="flex items-center gap-3 border-t-2 border-hairline pt-3" aria-live="polite">
        {mode === 'voice' ? (
          phase === 'error' ? <MicOff className="size-5" aria-hidden="true" /> : <Mic className="size-5" aria-hidden="true" />
        ) : (
          <Keyboard className="size-5" aria-hidden="true" />
        )}
        <span className="text-[15px] font-bold">{label[phase]}</span>
        {mode === 'voice' && <LevelMeter level={level} />}
      </div>
    </Card>
  );
}

// ── the candidate's own code, with the asked-about lines highlighted ──
const fileCache = new Map<string, Promise<string | null>>();
function rawUrl(repoUrl: string, sha: string, path: string): string | null {
  const m = repoUrl.match(/^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/);
  if (!m || !/^[0-9a-f]{40}$/.test(sha)) return null;
  return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${sha}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

function CodePanel({ repoUrl, sha, question }: { repoUrl: string; sha: string | null; question: Question | null }) {
  const [code, setCode] = useState<{ key: string; text: string | null } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const key = question && sha ? `${sha}:${question.file}` : null;

  useEffect(() => {
    if (!key || !question || !sha) return;
    const url = rawUrl(repoUrl, sha, question.file);
    if (!url) return;
    if (!fileCache.has(url)) fileCache.set(url, fetch(url).then((r) => (r.ok ? r.text() : null)).catch(() => null));
    let live = true;
    fileCache.get(url)!.then((text) => live && setCode({ key, text }));
    return () => {
      live = false;
    };
  }, [key, question, repoUrl, sha]);

  useEffect(() => {
    if (!question || code?.key !== key) return;
    const el = scroller.current?.querySelector(`[data-line="${question.start_line}"]`) as HTMLElement | null;
    if (el && scroller.current) scroller.current.scrollTo({ top: Math.max(0, el.offsetTop - 48), behavior: 'smooth' });
  }, [code, key, question]);

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-card border-2 border-line bg-coal text-ink shadow-[4px_4px_0_#f97316]">
      <div className="flex items-center gap-2 border-b-2 border-soot px-4 py-2.5 font-mono text-[13px]">
        <FileCode2 className="size-4 shrink-0 text-ember" aria-hidden="true" />
        <span className="truncate">{question ? question.file : 'Your code'}</span>
      </div>
      <div ref={scroller} className="relative max-h-[40vh] min-h-40 overflow-auto py-2 lg:max-h-[calc(100dvh-14rem)]">
        {!question && <p className="m-0 px-4 py-6 text-[15px] text-ash">The code for each question appears here, with the lines being asked about highlighted.</p>}
        {question && code?.key === key && code.text === null && <p className="m-0 px-4 py-6 text-[15px] text-ash">Could not load this file from GitHub. The question is about {question.file}, lines {question.start_line}–{question.end_line}.</p>}
        {question && code?.key === key && code.text !== null && (
          <pre className="m-0 font-mono text-[13px] leading-[1.6]">
            {code.text.split('\n').map((line, i) => {
              const n = i + 1;
              const hot = n >= question.start_line && n <= question.end_line;
              return (
                <div key={n} data-line={n} className={cn('flex pr-4', hot ? 'bg-ember/25 shadow-[inset_4px_0_0_#f97316]' : 'opacity-70')}>
                  <span className="w-12 shrink-0 select-none pr-3 text-right text-stone">{n}</span>
                  <code className="whitespace-pre">{line || ' '}</code>
                </div>
              );
            })}
          </pre>
        )}
      </div>
    </div>
  );
}

function TranscriptPanel({ turns }: { turns: ShownTurn[] }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [turns]);
  return (
    <Card shadow={4} className="flex h-full flex-col overflow-hidden p-0">
      <div className="border-b-2 border-line px-4 py-2.5 font-mono text-[12px] font-bold uppercase tracking-[0.06em]">Live transcript</div>
      <div className="flex max-h-[40vh] min-h-40 flex-col gap-3 overflow-auto p-4 lg:max-h-[calc(100dvh-14rem)]" aria-live="polite">
        {turns.length === 0 && <p className="m-0 text-[15px] text-muted">Captions appear here as you talk.</p>}
        {turns.map((t) => (
          <div key={t.key} className={cn('flex flex-col gap-0.5', t.live && 'opacity-70')}>
            <span className={cn('font-mono text-[11px] font-bold uppercase tracking-[0.06em]', t.role === 'candidate' ? 'text-ember-ink' : 'text-muted')}>
              {t.role === 'candidate' ? 'You' : 'Interviewer'}
            </span>
            <p className="m-0 text-[15px] leading-[1.5]">{t.text}</p>
          </div>
        ))}
        <div ref={end} />
      </div>
    </Card>
  );
}

// ── voice: Gemini Live in the browser ───────────────────────────────────
type EngineProps = {
  info: Info;
  startedAt: number;
  integrityRef: React.RefObject<Integrity>;
  setPhase: (p: Phase) => void;
  setProblem: (p: string | null) => void;
  finishRef: React.MutableRefObject<() => Promise<void>>;
  onDone: () => void;
};

function VoiceEngine({
  info,
  headphones,
  startedAt,
  integrityRef,
  question,
  showQuestion,
  setTurns,
  setPhase,
  setLevel,
  voiceLevelRef,
  setProblem,
  finishRef,
  onDone,
}: EngineProps & {
  headphones: boolean;
  question: Question | null;
  showQuestion: (n: number) => Promise<void>;
  setTurns: (t: ShownTurn[]) => void;
  setLevel: (l: number) => void;
  voiceLevelRef: React.MutableRefObject<() => number>;
}) {
  const qRef = useRef<number | null>(question?.number ?? null);
  useEffect(() => {
    qRef.current = question?.number ?? qRef.current;
  }, [question]);

  useEffect(() => {
    let disposed = false;
    let session: LiveSession | null = null;
    let mic: MicHandle | null = null;
    const player = new Player();
    voiceLevelRef.current = () => player.level;
    // Continue numbering after a reload: the server skips turns it already has.
    const tb = new TranscriptBuilder(info.turn_seq ?? 0);
    let saved = info.turn_seq ?? 0;
    let ready = false;
    const bootAt = Date.now();
    let handle: string | undefined;
    let ending = false;
    let lastVoiceAt = Date.now();
    let interviewerDoneAt: number | null = null;
    let awaitingAnswer = false;
    let nudgesThisQ = 0;
    let nudgeQ: number | null = null;
    const sentNotes = new Set<string>();
    const elapsed = () => Date.now() - startedAt;

    const render = () =>
      setTurns(tb.all.map((t, i) => ({ key: `${t.seq || 'live'}-${i}`, role: t.role, text: t.text, live: 'live' in t && !!t.live })));

    async function save(final = false) {
      const pending: LiveTurn[] = tb.since(saved);
      if (!pending.length && !final) {
        await supabase().rpc('append_interview_events', { p_interview_id: info.id, p_turns: [], p_integrity: integrityRef.current });
        return;
      }
      const { data, error } = await supabase().rpc('append_interview_events', { p_interview_id: info.id, p_turns: pending, p_integrity: integrityRef.current });
      if (!error && typeof data === 'number') saved = data;
    }

    async function finish(reason = 'finished') {
      if (ending) return;
      ending = true;
      setPhase('ending');
      tb.close();
      render();
      session?.close();
      mic?.stop();
      player.close();
      await save(true).catch(() => {});
      await supabase().rpc('finish_interview', { p_interview_id: info.id, p_reason: reason });
      if (!disposed) onDone();
    }
    finishRef.current = () => finish('ended by candidate');

    function onToolCall(calls: ToolCall[]) {
      session?.respond(calls);
      for (const c of calls) {
        if (c.name === 'mark_question') {
          const n = Number(c.args?.number);
          if (Number.isInteger(n) && n >= 1) {
            if (tb.openRole === 'candidate') tb.close();
            tb.retag(n);
            qRef.current = n;
            if (nudgeQ !== n) {
              nudgeQ = n;
              nudgesThisQ = 0;
            }
            void showQuestion(n);
          }
        } else if (c.name === 'end_interview') {
          // let the closing words finish playing
          setTimeout(() => void finish('interviewer closed'), Math.min(8000, player.remaining * 1000 + 800));
        }
      }
    }

    async function connect(resume?: string) {
      const t = await callFunction<{ token: string; wsUrl: string; model: string }>('interview', { action: 'token', interview_id: info.id, ...(resume ? { resume_handle: resume } : {}) });
      if (disposed) return;
      session = new LiveSession({
        onReady: () => {
          ready = true;
          console.info(`[interview] voice ready in ${Date.now() - bootAt} ms`);
          setPhase('speaking');
          if (!resume && tb.turns.length === 0 && info.question_number === 0) session?.sendNote('[APP] The candidate has joined. Start the interview with your greeting.');
        },
        onAudio: (b64) => {
          player.play(b64);
          setPhase('speaking');
        },
        onOutputText: (text) => {
          tb.add('interviewer', text, qRef.current, elapsed());
          render();
        },
        onInputText: (text) => {
          if (tb.openRole !== 'candidate' && awaitingAnswer && interviewerDoneAt) {
            integrityRef.current.answer_delays_ms.push(Math.max(0, Date.now() - interviewerDoneAt));
            awaitingAnswer = false;
          }
          lastVoiceAt = Date.now();
          tb.add('candidate', text, qRef.current, elapsed());
          render();
        },
        onTurnComplete: () => {
          tb.close();
          render();
          interviewerDoneAt = Date.now() + player.remaining * 1000;
          awaitingAnswer = true;
          setTimeout(() => !ending && setPhase('listening'), player.remaining * 1000);
        },
        onInterrupted: () => {
          player.stop();
          tb.close();
          render();
          setPhase('listening');
        },
        onToolCall,
        onResumeHandle: (h) => {
          handle = h;
        },
        onGoAway: () => {
          // the server will drop this connection soon: move to a fresh one, keeping the conversation
          if (!ending && handle) void reconnect();
        },
        onClose: (code) => {
          if (ending || disposed || code === 1000) return;
          void reconnect();
        },
      });
      session.connect(t.wsUrl, t.token, t.model);
    }

    let reconnecting = false;
    let bootTries = 0;
    let lastBootTry = bootAt;
    async function reconnect() {
      if (reconnecting || ending) return;
      reconnecting = true;
      integrityRef.current.reconnects++;
      setPhase('connecting');
      tb.close();
      render();
      try {
        session?.close();
        await connect(handle);
        setProblem(null);
      } catch (e) {
        setPhase('error');
        setProblem(`${(e as Error).message} You can continue in text mode.`);
      } finally {
        reconnecting = false;
      }
    }

    // Deferred a tick so React's dev double-mount does not mint a second (wasted) Live token.
    const boot = setTimeout(async () => {
      try {
        await player.unlock();
        mic = await startMic(
          (pcm) => {
            if (!session?.open || ending) return;
            // without headphones the mic hears the interviewer: pause the uplink while it speaks
            if (!headphones && (player.playing || (interviewerDoneAt && Date.now() < interviewerDoneAt + 300))) return;
            session.sendAudio(pcm);
          },
          (l) => {
            setLevel(l);
            if (l > SPEECH_LEVEL && !player.playing) lastVoiceAt = Date.now();
          },
        );
        integrityRef.current.mic_ok = true;
        await connect();
      } catch (e) {
        if (disposed) return;
        setPhase('error');
        setProblem(e instanceof DOMException ? 'We could not use your microphone. You can continue in text mode.' : `${(e as Error).message} You can continue in text mode.`);
      }
    }, 30);

    const tick = setInterval(() => {
      // Watchdog: no session after 15 s → retry once, then offer text mode.
      if (!ready && !ending && !reconnecting && Date.now() - bootAt > 15_000 && Date.now() - lastBootTry > 15_000) {
        lastBootTry = Date.now();
        if (bootTries++ === 0) {
          setProblem('The voice connection is slow. Retrying…');
          void reconnect();
        } else {
          setPhase('error');
          setProblem('We could not connect the voice interview. You can continue in text mode.');
        }
      }
      if (ending || !session?.open) return;
      const e = elapsed();
      // time notes for the interviewer
      if (e >= (MINUTES - 2) * 60_000 && !sentNotes.has('2min')) {
        sentNotes.add('2min');
        session.sendNote('[APP] 2 minutes left');
      }
      if (e >= MINUTES * 60_000 && !sentNotes.has('up')) {
        sentNotes.add('up');
        session.sendNote('[APP] time is up');
      }
      if (e >= (MINUTES + 2) * 60_000) void finish('time limit');
      // silence: rephrase once, then move on (the interviewer prompt handles both)
      const quietSince = Math.max(lastVoiceAt, interviewerDoneAt ?? 0);
      if (awaitingAnswer && !player.playing && tb.openRole !== 'candidate' && Date.now() - quietSince > SILENCE_MS && nudgesThisQ < 2) {
        nudgesThisQ++;
        integrityRef.current.nudges++;
        integrityRef.current.long_silences++;
        lastVoiceAt = Date.now();
        session.sendNote('[APP] silent');
      }
    }, 1000);
    const autosave = setInterval(() => void save().catch(() => {}), 4000);

    return () => {
      disposed = true;
      clearTimeout(boot);
      clearInterval(tick);
      clearInterval(autosave);
      if (!ending) {
        tb.close();
        void save(true).catch(() => {});
      }
      session?.close();
      mic?.stop();
      player.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one session per mount
  }, []);

  return null;
}

// ── text: the server writes the transcript ───────────────────────────────
function TextEngine({ info, startedAt, integrityRef, setQuestion, setPhase, setProblem, finishRef, onDone }: EngineProps & { setQuestion: (q: Question) => void }) {
  const [msgs, setMsgs] = useState<Array<{ role: 'interviewer' | 'candidate'; text: string }>>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ event?: 'start' | 'retry' } | null>(null);
  const lastActivity = useRef(0); // set when the interviewer's first message arrives
  const ending = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  type TurnRes = { message: string; question_number: number; done: boolean; question: Question | null; resumed?: boolean };

  const turn = useCallback(
    async (body: { message?: string; event?: 'start' | 'silence' | 'retry' }) => {
      setBusy(true);
      setPhase('thinking');
      setFailed(null);
      try {
        const r = await callFunction<TurnRes>('interview', { action: 'turn', interview_id: info.id, ...body });
        if (r.message) setMsgs((m) => [...m, { role: 'interviewer', text: r.message }]);
        if (r.question) setQuestion(r.question);
        lastActivity.current = Date.now();
        if (r.done) {
          ending.current = true;
          setPhase('ending');
          setTimeout(onDone, 2500);
        } else setPhase('listening');
      } catch (e) {
        setPhase('listening');
        setProblem((e as Error).message);
        setFailed({ event: body.event === 'start' ? 'start' : 'retry' });
      } finally {
        setBusy(false);
      }
    },
    [info.id, onDone, setPhase, setProblem, setQuestion],
  );

  useEffect(() => {
    // Deferred a tick: React's dev double-mount cancels the first one before it sends anything.
    const t = setTimeout(() => void turn({ event: 'start' }), 30);
    return () => clearTimeout(t);
  }, [turn]);

  useEffect(() => {
    finishRef.current = async () => {
      if (ending.current) return;
      ending.current = true;
      setPhase('ending');
      await supabase().rpc('append_interview_events', { p_interview_id: info.id, p_turns: [], p_integrity: integrityRef.current });
      await supabase().rpc('finish_interview', { p_interview_id: info.id, p_reason: 'ended by candidate' });
      onDone();
    };
  }, [finishRef, info.id, integrityRef, onDone, setPhase]);

  // silence (no typing for a while): rephrase once, then move on. The count resets when the candidate answers.
  const nudged = useRef(0);
  const answers = msgs.filter((m) => m.role === 'candidate').length;
  const lastRole = msgs.at(-1)?.role;
  useEffect(() => {
    nudged.current = 0;
  }, [answers]);
  useEffect(() => {
    const t = setInterval(() => {
      if (ending.current) return;
      if (Date.now() - startedAt >= (MINUTES + 2) * 60_000) void finishRef.current();
      if (!busy && lastRole === 'interviewer' && lastActivity.current > 0 && Date.now() - lastActivity.current > TEXT_SILENCE_MS && nudged.current < 2) {
        nudged.current++;
        integrityRef.current.nudges++;
        integrityRef.current.long_silences++;
        lastActivity.current = Date.now();
        void turn({ event: 'silence' });
      }
    }, 1000);
    return () => clearInterval(t);
  }, [busy, finishRef, integrityRef, lastRole, startedAt, turn]);
  // integrity counters (tab switches, pastes) are saved every 10 s
  useEffect(() => {
    const save = setInterval(() => void supabase().rpc('append_interview_events', { p_interview_id: info.id, p_turns: [], p_integrity: integrityRef.current }), 10_000);
    return () => clearInterval(save);
  }, [info.id, integrityRef]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [msgs]);

  async function send() {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft('');
    setProblem(null);
    setMsgs((m) => [...m, { role: 'candidate', text }]);
    await turn({ message: text });
  }

  return (
    <Card shadow={4} className="flex h-full flex-col overflow-hidden p-0">
      <div className="border-b-2 border-line px-4 py-2.5 font-mono text-[12px] font-bold uppercase tracking-[0.06em]">Interview chat</div>
      <div className="flex max-h-[45vh] min-h-48 flex-col gap-3 overflow-auto p-4 lg:max-h-[calc(100dvh-20rem)]" aria-live="polite">
        {msgs.length === 0 && <p className="m-0 text-[15px] text-muted">The interviewer is joining…</p>}
        {msgs.map((m, i) => (
          <div key={i} className={cn('flex flex-col gap-0.5', m.role === 'candidate' && 'items-end text-right')}>
            <span className={cn('font-mono text-[11px] font-bold uppercase tracking-[0.06em]', m.role === 'candidate' ? 'text-ember-ink' : 'text-muted')}>
              {m.role === 'candidate' ? 'You' : 'Interviewer'}
            </span>
            <p className={cn('m-0 max-w-[90%] whitespace-pre-wrap rounded-card border-2 px-3 py-2 text-[15px] leading-[1.5]', m.role === 'candidate' ? 'border-line bg-ember/15' : 'border-hairline bg-card')}>{m.text}</p>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form
        className="flex flex-col gap-2 border-t-2 border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label htmlFor="answer" className="sr-only">
          Your answer
        </label>
        <Textarea
          id="answer"
          rows={3}
          value={draft}
          maxLength={2000}
          placeholder="Type your answer…"
          onChange={(e) => {
            setDraft(e.target.value);
            lastActivity.current = Date.now();
          }}
          onPaste={(e) => {
            integrityRef.current.paste_count++;
            integrityRef.current.paste_chars += e.clipboardData.getData('text').length;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <div className="flex items-center justify-between gap-2">
          {failed ? (
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void turn({ event: failed.event })}>
              Try again
            </Button>
          ) : (
            <span className="hidden text-[13px] text-muted sm:inline">Ctrl/⌘ + Enter to send</span>
          )}
          <Button type="submit" variant="primary" size="sm" disabled={busy || !draft.trim()}>
            <Send aria-hidden="true" /> Send
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ── ended without a normal finish: time ran out, or the invite was cancelled ──
function Ended() {
  return (
    <Container className="py-8">
      <EmptyState
        as="h1"
        title="This interview has ended"
        body="If you answered at least two questions, your answers are saved and will be reviewed. If not, ask the Forge10 team for a new invite."
        action={<Button asChild variant="secondary"><Link href="/builder">Back to my applications</Link></Button>}
      />
    </Container>
  );
}

// ── done ─────────────────────────────────────────────────────────────────
function Done() {
  return (
    <Container className="flex max-w-2xl flex-col items-start gap-5 py-12">
      <CheckCircle2 className="size-12 text-ink" aria-hidden="true" />
      <PageTitle>Interview done. Thank you!</PageTitle>
      <p className="m-0 text-[17px] leading-[1.55] text-body">
        Your answers are saved. A person at Forge10 reviews every interview together with your code, and the company sees the shortlist soon. We will
        let you know either way.
      </p>
      <Button asChild variant="primary">
        <Link href="/builder">Back to my applications</Link>
      </Button>
    </Container>
  );
}
