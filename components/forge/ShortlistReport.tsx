'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ExternalLink, FileText } from 'lucide-react';
import { callFunction, supabase } from '@/lib/supabase';
import { type Funnel, type RankingEntry, SCORE_FIELDS, SCORE_LABELS, TOP_CARDS } from '@/lib/report';
import { OFFICIAL_WEIGHTS, isOfficial, rerank, type Reranked, type Weights } from '@/lib/shortlist';
import type { DemoCandidate } from '@/lib/demo/shortlist';
import type { Integrity } from '@/lib/interview/integrity';
import { cn, formatDate } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { ChoiceButtons, DecisionPanel, useRoom, type Room, type RoomApi } from '@/components/shortlist/decisions';
import { CountUp, EASE, HeatBar } from '@/components/shortlist/heat';
import { ProofDrawer, type ScoreKey } from '@/components/shortlist/ProofDrawer';
import { WeightPanel } from '@/components/shortlist/WeightPanel';
import { ForgeFloor } from './ForgeFloor';
import { ErrorState } from './states';
import { EvidenceList, IntegrityBox, Transcript, type Evidence, type TranscriptTurn } from './InterviewEvidence';

export type ShortlistData = {
  funnel: Partial<Funnel>;
  ranking: RankingEntry[];
  generated_at: string;
  published: boolean;
  published_at: string | null;
};

type Section = 'scores' | 'code' | 'transcript';
type Open = { entry: RankingEntry; section: Section; score: ScoreKey } | null;
type Show = (entry: RankingEntry, at: Section | ScoreKey) => void;
const isScore = (x: string): x is ScoreKey => (SCORE_FIELDS as readonly string[]).includes(x);

const SHORT_LABEL: Record<ScoreKey, string> = {
  code_quality: 'Code',
  problem_solving: 'Problem',
  interview: 'Interview',
  tests_docs: 'Tests',
};

/**
 * The shortlist report, shared by the company's Shortlist tab, the admin preview and the public /demo.
 * No college, city or other personal details anywhere: only the work, the scores and the interview.
 * `room` turns on the decision room; `proofs` (demo) opens Proof View instead of the live drawer.
 */
export function ShortlistReport({
  roleTitle,
  companyName,
  challenge,
  shortlist,
  room: roomApi,
  proofs,
}: {
  roleTitle: string;
  companyName: string;
  challenge: { title: string; time_limit_hours: number } | null;
  shortlist: ShortlistData;
  room?: RoomApi;
  proofs?: Record<string, DemoCandidate>;
}) {
  const [open, setOpen] = useState<Open>(null);
  const [weights, setWeights] = useState<Weights>(OFFICIAL_WEIGHTS);
  const room = useRoom(roomApi);
  const ranked = useMemo(() => rerank(shortlist.ranking, weights), [shortlist.ranking, weights]);
  const mine = !isOfficial(weights);
  const top = ranked.slice(0, TOP_CARDS);
  const rest = ranked.slice(TOP_CARDS);
  const f = shortlist.funnel;
  const show: Show = (entry, at) =>
    setOpen({ entry, section: at === 'interview' ? 'transcript' : isScore(at) ? 'code' : at, score: isScore(at) ? at : at === 'transcript' ? 'interview' : 'code_quality' });


  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-4">
        <h2 className="m-0 break-words font-display text-[clamp(28px,4.2vw,44px)] font-extrabold leading-[1.05] tracking-[-0.03em] text-balance">
          {roleTitle} · {companyName}
        </h2>
        {challenge && (
          <p className="m-0 max-w-[72ch] text-[16px] leading-[1.55] text-body sm:text-[17px]">
            <strong className="text-ink">The challenge:</strong> {challenge.title}. {challenge.time_limit_hours} hours. AI tools allowed, and every
            finalist explained their own code in a live AI interview.
          </p>
        )}
      </header>

      <section aria-label="How the shortlist was made" className="flex flex-col gap-5 rounded-card border-2 border-line bg-card p-5 sm:p-7">
        <ForgeFloor funnel={{ ...f, shortlisted: shortlist.ranking.length }} />
        {!!f.flagged && (
          <p className="m-0 border-t-2 border-hairline pt-4 text-[15px] text-body">
            <strong className="text-ink">{f.flagged} left out:</strong> they could not explain their own code in the interview.
          </p>
        )}
      </section>

      <WeightPanel weights={weights} onChange={setWeights} />

      <section aria-labelledby="top-h" className="flex flex-col gap-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="top-h" className="m-0 font-display text-[32px] font-extrabold tracking-[-0.02em]">
            {mine ? `Your top ${top.length}` : `Top ${top.length}`}
          </h2>
          {room && (
            <p className="m-0 text-[15px] text-body" role="status">
              {room.counts.call} to call, {room.counts.maybe} maybe, {room.counts.pass} passed
            </p>
          )}
        </div>
        <ol className="m-0 grid list-none grid-cols-1 gap-6 p-0 md:grid-cols-2 xl:grid-cols-3">
          <AnimatePresence mode="popLayout" initial={false}>
            {top.map((e) => (
              <motion.li key={e.submission_id} layout {...MOVE} className="min-w-0">
                <TopCard entry={e} mine={mine} onShow={show} room={room} />
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
      </section>

      {rest.length > 0 && (
        <section aria-labelledby="rest-h" className="flex flex-col gap-5">
          <h2 id="rest-h" className="m-0 font-display text-[32px] font-extrabold tracking-[-0.02em]">
            Ranks {TOP_CARDS + 1}–{ranked.length}
          </h2>
          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            <AnimatePresence mode="popLayout" initial={false}>
              {rest.map((e) => (
                <motion.li key={e.submission_id} layout {...MOVE}>
                  <Row entry={e} mine={mine} onShow={show} room={room} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ol>
        </section>
      )}

      <footer className="flex flex-col gap-2 border-t-2 border-line pt-4 text-[14px] text-muted sm:flex-row sm:justify-between">
        <span>Every score opens the code and the interview behind it.</span>
        <span>
          Built {formatDate(shortlist.generated_at)}
          {shortlist.published_at ? `, published ${formatDate(shortlist.published_at)}` : ''}. Questions: forge10hq@gmail.com
        </span>
      </footer>

      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        {open &&
          (proofs?.[open.entry.submission_id] ? (
            <ProofDrawer c={proofs[open.entry.submission_id]} initial={open.score} room={room} />
          ) : (
            <CandidateDrawer entry={open.entry} section={open.section} room={room} />
          ))}
      </Sheet>
    </div>
  );
}

const MOVE = {
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0 },
  transition: EASE,
};

// ── pieces ───────────────────────────────────────────────────────────────
function ScoreBars({ entry, onShow }: { entry: RankingEntry; onShow?: Show }) {
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {SCORE_FIELDS.map((k, i) => {
        const cells = (
          <>
            <span className="text-left text-[14px] text-body">
              {SCORE_LABELS[k]}
              {entry.adjusted.includes(k) && (
                <span className="ml-1 font-mono text-[11px] text-ember-ink" title="Adjusted by Forge10 after review">
                  *
                </span>
              )}
            </span>
            <HeatBar value={entry.scores[k]} delay={i * 0.08} />
            <span className={cn('text-right font-mono text-[14px] font-bold tabular-nums', onShow && 'underline decoration-stone underline-offset-4 group-hover:decoration-ember')}>
              {entry.scores[k]}
            </span>
          </>
        );
        const cls = 'grid w-full grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_2rem] items-center gap-3';
        return (
          <li key={k}>
            {onShow ? (
              <button type="button" onClick={() => onShow(entry, k)} className={cn(cls, 'group -mx-2 min-h-9 w-[calc(100%+16px)] cursor-pointer rounded-btn px-2 hover:bg-paper-2')}>
                {cells}
                <span className="sr-only">out of 100: see the proof for {entry.name}</span>
              </button>
            ) : (
              <div className={cn(cls, 'min-h-8')}>{cells}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** With your own weights: your rank first, the official Forge10 rank always beside it. */
function RankLine({ e, mine }: { e: Reranked; mine: boolean }) {
  const moved = e.rank - e.yourRank;
  return (
    <span className="font-mono text-[13px] font-bold text-ember-ink">
      #{e.yourRank}
      {mine && (
        <span className="font-medium text-muted">
          {' '}
          for you, Forge10 #{e.rank}
          {moved !== 0 && <span className={moved > 0 ? 'text-gold' : 'text-stone'}>{moved > 0 ? ` ▲${moved}` : ` ▼${-moved}`}</span>}
        </span>
      )}
    </span>
  );
}

const linkCls = 'inline-flex min-h-9 cursor-pointer items-center text-[14px] text-body underline decoration-stone underline-offset-4 hover:decoration-ember';

function TopCard({ entry: e, mine, onShow, room }: { entry: Reranked; mine: boolean; onShow: Show; room: Room | null }) {
  return (
    <div className={cn('flex h-full flex-col gap-4 rounded-card border-2 bg-card p-5 sm:p-6', e.yourRank === 1 ? 'gold-shimmer border-transparent' : 'border-line')}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <RankLine e={e} mine={mine} />
          <h3 className="m-0 break-words font-display text-[26px] font-extrabold leading-tight tracking-[-0.02em]">{e.name}</h3>
        </div>
        <CountUp value={e.yourScore} className="font-display text-[48px] font-extrabold leading-none" />
      </div>
      <ScoreBars entry={e} onShow={onShow} />
      {e.adjusted.length > 0 && <p className="m-0 font-mono text-[11px] text-muted">* adjusted by Forge10 after a human review</p>}
      <p className="m-0 text-[15px] leading-[1.5]">
        <strong>Strengths:</strong> {e.strengths}
      </p>
      <p className="m-0 text-[15px] leading-[1.5]">
        <strong>Watch out:</strong> {e.watch_out}
      </p>
      <div className="mt-auto flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-5">
          {e.repo_url && (
            <a href={e.repo_url} target="_blank" rel="noreferrer" className={linkCls}>
              Code<span className="sr-only"> of {e.name} (opens GitHub)</span>
            </a>
          )}
          <button type="button" className={linkCls} onClick={() => onShow(e, 'transcript')}>
            Interview<span className="sr-only"> of {e.name}</span>
          </button>
          <button type="button" className={linkCls} onClick={() => onShow(e, 'scores')}>
            Notes and intro<span className="sr-only"> for {e.name}</span>
          </button>
        </div>
        {room && <ChoiceButtons id={e.submission_id} name={e.name} room={room} />}
      </div>
    </div>
  );
}

function Row({ entry: e, mine, onShow, room }: { entry: Reranked; mine: boolean; onShow: Show; room: Room | null }) {
  return (
    <div className="grid items-center gap-x-5 gap-y-3 rounded-card border-2 border-line bg-card p-4 lg:grid-cols-[minmax(0,1fr)_auto_3rem_auto]">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <RankLine e={e} mine={mine} />
          <button type="button" className="w-fit cursor-pointer text-left text-[17px] font-bold underline decoration-stone underline-offset-4 hover:decoration-ember" onClick={() => onShow(e, 'scores')}>
            {e.name}
          </button>
          <span className="text-[14px] text-body">{e.note}</span>
        </div>
        <CountUp value={e.yourScore} className="font-display text-[30px] font-extrabold leading-none lg:hidden" />
      </div>
      <div className="grid grid-cols-4 gap-1">
        {SCORE_FIELDS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => onShow(e, k)}
            className="flex min-h-11 cursor-pointer flex-col items-center justify-center rounded-btn px-2 hover:bg-paper-2"
          >
            <span className="text-[12px] text-muted">{SHORT_LABEL[k]}</span>
            <span className="font-mono text-[15px] font-bold tabular-nums underline decoration-stone underline-offset-4">
              {e.scores[k]}
              {e.adjusted.includes(k) && <span className="text-ember-ink">*</span>}
            </span>
            <span className="sr-only">out of 100: see the proof for {e.name}</span>
          </button>
        ))}
      </div>
      <CountUp value={e.yourScore} className="hidden text-right font-display text-[30px] font-extrabold leading-none lg:block" />
      {room && <ChoiceButtons id={e.submission_id} name={e.name} room={room} compact />}
    </div>
  );
}

// ── candidate drawer ─────────────────────────────────────────────────────
type Detail = {
  submission: { repo_url: string; resume_path: string | null } | null;
  screening: { code_summary: string | null; strengths: string[] | null; weaknesses: string[] | null; repo_manifest: { sha?: string; files?: { path: string }[] } | null } | null;
  interview: {
    mode: 'voice' | 'text';
    transcript: TranscriptTurn[];
    scores: { understanding_of_own_code?: number; communication?: number; depth?: number } | null;
    summary: string | null;
    report: { evidence?: Evidence[]; concerns?: string[]; talk_ratio?: number | null; redactions?: number; dropped_quotes?: number } | null;
    integrity: Partial<Integrity> | null;
  } | null;
};

const SHA_RE = /^[0-9a-f]{40}$/;
const H3 = 'm-0 font-mono text-[12px] font-bold uppercase tracking-[0.06em] text-ember-ink';

function CandidateDrawer({ entry: e, section, room }: { entry: RankingEntry; section: Section; room: Room | null }) {
  const [state, setState] = useState<{ status: 'loading' | 'error' | 'ready'; d?: Detail }>({ status: 'loading' });
  const [resumeBusy, setResumeBusy] = useState(false);

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    const sb = supabase();
    const [sub, scr, iv] = await Promise.all([
      sb.from('submissions').select('repo_url, resume_path').eq('id', e.submission_id).maybeSingle(),
      sb.from('screenings').select('code_summary, strengths, weaknesses, repo_manifest').eq('submission_id', e.submission_id).maybeSingle(),
      e.interview_id
        ? sb.from('interviews').select('mode, transcript, scores, summary, report, integrity').eq('id', e.interview_id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (sub.error || scr.error || iv.error) return setState({ status: 'error' });
    setState({ status: 'ready', d: { submission: sub.data, screening: scr.data as Detail['screening'], interview: iv.data as unknown as Detail['interview'] } });
  }, [e.submission_id, e.interview_id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch when the drawer opens
    load();
  }, [load]);

  useEffect(() => {
    if (state.status !== 'ready' || section === 'scores') return;
    const t = setTimeout(() => {
      document.getElementById(`drawer-${section}`)?.scrollIntoView({ block: 'start' });
    }, 50);
    return () => clearTimeout(t);
  }, [state.status, section]);

  async function openResume() {
    setResumeBusy(true);
    try {
      const { url } = await callFunction<{ url: string | null }>('files', { action: 'resume_url', submission_id: e.submission_id });
      if (url) window.open(url, '_blank', 'noopener');
      else toast.error('This candidate did not upload a résumé.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open the résumé.');
    } finally {
      setResumeBusy(false);
    }
  }

  const d = state.d;
  const sha = d?.screening?.repo_manifest?.sha;
  const repo = d?.submission?.repo_url ?? e.repo_url;
  const codeUrl = sha && SHA_RE.test(sha) ? `${repo}/tree/${sha}` : repo;
  const fileUrl = (path: string) => (sha && SHA_RE.test(sha) ? `${repo}/blob/${sha}/${path}` : `${repo}`);
  const evidence = d?.interview?.report?.evidence ?? [];
  const sub = d?.interview?.scores;

  return (
    <SheetContent>
      <div className="flex flex-col gap-8 p-5 pt-16 sm:p-8 sm:pt-8">
        <header id="drawer-scores" className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-4 pr-12">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="font-mono text-[13px] font-bold text-ember-ink">#{e.rank} on the shortlist</span>
              <SheetTitle className="break-words">{e.name}</SheetTitle>
            </div>
            <span className="font-display text-[52px] font-extrabold leading-none tabular-nums" aria-label={`Overall score ${e.overall}`}>
              {e.overall}
            </span>
          </div>
          <SheetDescription className="sr-only">Code, scores, interview transcript and integrity notes for {e.name}.</SheetDescription>
          <ScoreBars entry={e} />
          {e.adjusted.length > 0 && <p className="m-0 font-mono text-[11px] text-muted">* adjusted by Forge10 after a human review</p>}
          <div className="flex flex-wrap gap-3">
            <Button asChild variant="secondary" size="sm">
              <a href={codeUrl} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden="true" /> Code on GitHub
              </a>
            </Button>
            <Button variant="secondary" size="sm" onClick={openResume} disabled={resumeBusy || (state.status === 'ready' && !d?.submission?.resume_path)}>
              <FileText aria-hidden="true" /> {state.status === 'ready' && !d?.submission?.resume_path ? 'No résumé uploaded' : 'Résumé'}
            </Button>
          </div>
        </header>

        <section className="flex flex-col gap-3">
          <p className="m-0 text-[15px] leading-[1.55]">
            <strong>Strengths:</strong> {e.strengths}
          </p>
          <p className="m-0 text-[15px] leading-[1.55]">
            <strong>Watch out:</strong> {e.watch_out}
          </p>
          <p className="m-0 rounded-btn bg-paper-2 p-3 text-[15px] leading-[1.55]">
            <strong>Ask in interview:</strong> {e.ask_in_interview}
          </p>
        </section>

        {room && <DecisionPanel id={e.submission_id} name={e.name} room={room} />}

        {state.status === 'loading' && (
          <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading candidate details">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        )}
        {state.status === 'error' && <ErrorState title="Could not load this candidate" onRetry={load} />}

        {d && (
          <>
            <section id="drawer-code" className="flex scroll-mt-4 flex-col gap-3">
              <h3 className={H3}>Code review</h3>
              {d.screening?.code_summary && <p className="m-0 text-[15px] leading-[1.55]">{d.screening.code_summary}</p>}
              <div className="grid gap-4 sm:grid-cols-2">
                <NoteList title="Went well" items={d.screening?.strengths ?? []} />
                <NoteList title="Could be better" items={d.screening?.weaknesses ?? []} />
              </div>
              {!!d.screening?.repo_manifest?.files?.length && (
                <details className="rounded-btn border-2 border-hairline p-3">
                  <summary className="cursor-pointer font-mono text-[12px] font-bold uppercase tracking-[0.04em]">
                    Files reviewed ({d.screening.repo_manifest.files.length})
                  </summary>
                  <ul className="mt-3 flex list-none flex-col gap-1 p-0 font-mono text-[13px]">
                    {d.screening.repo_manifest.files.map((f) => (
                      <li key={f.path} className="break-all">
                        <a href={fileUrl(f.path)} target="_blank" rel="noreferrer" className="underline decoration-hairline underline-offset-4 hover:decoration-ink">
                          {f.path}
                        </a>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>

            {d.interview ? (
              <section id="drawer-transcript" className="flex scroll-mt-4 flex-col gap-4">
                <h3 className={H3}>AI interview</h3>
                {sub && (
                  <dl className="m-0 grid grid-cols-3 gap-2">
                    {(
                      [
                        ['Own code', sub.understanding_of_own_code],
                        ['Communication', sub.communication],
                        ['Depth', sub.depth],
                      ] as const
                    ).map(([label, v]) => (
                      <div key={label} className="flex min-w-0 flex-col gap-1 rounded-btn border-2 border-line bg-card p-2 sm:p-3">
                        <dt className="font-mono text-[10px] font-bold uppercase leading-tight tracking-[0.04em] text-muted sm:text-[11px]">{label}</dt>
                        <dd className="m-0 font-display text-[24px] font-extrabold tabular-nums">{v ?? '—'}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {d.interview.summary && <p className="m-0 whitespace-pre-line text-[15px] leading-[1.55]">{d.interview.summary}</p>}
                <EvidenceList evidence={evidence} dropped={d.interview.report?.dropped_quotes} />
                {!!d.interview.report?.concerns?.length && <NoteList title="Concerns" items={d.interview.report.concerns} />}
                <IntegrityBox integrity={d.interview.integrity} talkRatio={d.interview.report?.talk_ratio} />
                <Transcript turns={d.interview.transcript ?? []} evidence={evidence} mode={d.interview.mode} redactions={d.interview.report?.redactions} maxHeight={false} />
              </section>
            ) : (
              <p className="m-0 text-[15px] text-muted">No interview on record.</p>
            )}
          </>
        )}
      </div>
    </SheetContent>
  );
}

function NoteList({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="flex flex-col gap-1">
      <h4 className="m-0 text-[14px] font-bold">{title}</h4>
      <ul className="m-0 flex flex-col gap-1 pl-5 text-[15px] leading-[1.5]">
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  );
}
