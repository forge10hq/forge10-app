'use client';
import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, FileText } from 'lucide-react';
import { callFunction, supabase } from '@/lib/supabase';
import { type Funnel, type RankingEntry, SCORE_FIELDS, SCORE_LABELS, TOP_CARDS } from '@/lib/report';
import { WEIGHTS } from '@/lib/scoring';
import type { Integrity } from '@/lib/interview/integrity';
import { cn, formatDate } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { Card, Eyebrow } from './bits';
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
type Open = { entry: RankingEntry; section: Section } | null;

const SHORT_LABEL: Record<(typeof SCORE_FIELDS)[number], string> = {
  code_quality: 'Code',
  problem_solving: 'Problem',
  interview: 'Interview',
  tests_docs: 'Tests',
};

/**
 * The shortlist report (design/Shortlist.png), shared by the company's Shortlist tab and the admin preview.
 * No college, city or other personal details anywhere: only the work, the scores and the interview.
 */
export function ShortlistReport({
  roleTitle,
  companyName,
  challenge,
  shortlist,
}: {
  roleTitle: string;
  companyName: string;
  challenge: { title: string; time_limit_hours: number } | null;
  shortlist: ShortlistData;
}) {
  const [open, setOpen] = useState<Open>(null);
  const top = shortlist.ranking.slice(0, TOP_CARDS);
  const rest = shortlist.ranking.slice(TOP_CARDS);
  const f = shortlist.funnel;
  const show = (entry: RankingEntry, section: Section) => setOpen({ entry, section });

  const funnel: { n: number | undefined; label: string; hot?: boolean }[] = [
    { n: f.registered, label: 'registered' },
    { n: f.submitted, label: 'submitted working code' },
    { n: f.invited, label: 'invited to the AI interview' },
    { n: shortlist.ranking.length, label: 'shortlisted for you', hot: true },
    { n: f.flagged, label: 'flagged: couldn’t explain their own code' },
  ];

  return (
    <div className="flex flex-col gap-10">
      <Card shadow={6} className="flex flex-col gap-4 p-5 sm:p-9">
        <Eyebrow>Role</Eyebrow>
        <h2 className="m-0 break-words font-display text-[clamp(28px,4.2vw,44px)] font-extrabold leading-[1.05] tracking-[-0.03em] text-balance">
          {roleTitle} · {companyName}
        </h2>
        {challenge && (
          <p className="m-0 max-w-[80ch] text-[16px] leading-[1.55] text-body sm:text-[17px]">
            <strong className="text-ink">The challenge:</strong> {challenge.title}. {challenge.time_limit_hours} hours. AI tools allowed, and every
            finalist explained their own code in a live AI interview.
          </p>
        )}
      </Card>

      <section aria-label="Funnel" className="grid grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-3 lg:grid-cols-5">
        {funnel.map((x) => (
          <div key={x.label} className={cn('flex flex-col gap-1 border-t-4 pt-3', x.hot ? 'border-ember' : 'border-ink')}>
            <span className={cn('font-display text-[44px] font-extrabold leading-none tabular-nums', x.hot && 'text-ember-ink')}>{x.n ?? 0}</span>
            <span className="text-[15px] leading-[1.35] text-body">{x.label}</span>
          </div>
        ))}
      </section>

      <section aria-labelledby="how-h" className="flex flex-wrap items-center gap-3">
        <h2 id="how-h" className="m-0 mr-1 font-mono text-[13px] font-bold uppercase tracking-[0.06em] text-muted">
          How we score
        </h2>
        {SCORE_FIELDS.map((k) => (
          <span key={k} className="rounded-chip border-2 border-ink bg-card px-3 py-1.5 text-[14px]">
            {SCORE_LABELS[k]} {WEIGHTS[k]}%
          </span>
        ))}
      </section>

      <section aria-labelledby="top-h" className="flex flex-col gap-5">
        <h2 id="top-h" className="m-0 font-display text-[32px] font-extrabold tracking-[-0.02em]">
          Top {top.length}
        </h2>
        <ol className="m-0 grid list-none grid-cols-1 gap-6 p-0 md:grid-cols-2 xl:grid-cols-3">
          {top.map((e) => (
            <li key={e.submission_id} className="min-w-0">
              <TopCard entry={e} onShow={show} />
            </li>
          ))}
        </ol>
      </section>

      {rest.length > 0 && (
        <section aria-labelledby="rest-h" className="flex flex-col gap-5">
          <h2 id="rest-h" className="m-0 font-display text-[32px] font-extrabold tracking-[-0.02em]">
            Ranks {TOP_CARDS + 1}–{shortlist.ranking.length}
          </h2>
          <RestTable rows={rest} onShow={show} />
          <RestList rows={rest} onShow={show} />
        </section>
      )}

      <footer className="flex flex-col gap-2 border-t-2 border-ink pt-4 font-mono text-[13px] text-muted sm:flex-row sm:justify-between">
        <span>Every score opens the candidate’s code and interview transcript.</span>
        <span>
          Built {formatDate(shortlist.generated_at)}
          {shortlist.published_at ? ` · published ${formatDate(shortlist.published_at)}` : ''} · forge10hq@gmail.com
        </span>
      </footer>

      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        {open && <CandidateDrawer entry={open.entry} section={open.section} />}
      </Sheet>
    </div>
  );
}

// ── pieces ───────────────────────────────────────────────────────────────
function ScoreBars({ entry }: { entry: RankingEntry }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {SCORE_FIELDS.map((k) => (
        <li key={k} className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_2.25rem] items-center gap-3">
          <span className="text-[14px] text-body">
            {SCORE_LABELS[k]}
            {entry.adjusted.includes(k) && (
              <span className="ml-1 font-mono text-[11px] text-ember-ink" title="Adjusted by Forge10 after review">
                *
              </span>
            )}
          </span>
          <span className="h-2.5 rounded-full bg-hairline" aria-hidden="true">
            <span className="block h-full rounded-full bg-ember" style={{ width: `${entry.scores[k]}%` }} />
          </span>
          <span className="text-right font-mono text-[14px] font-bold tabular-nums">{entry.scores[k]}</span>
        </li>
      ))}
    </ul>
  );
}

const linkCls = 'font-mono text-[13px] text-body underline decoration-hairline underline-offset-4 hover:decoration-ink';

function TopCard({ entry: e, onShow }: { entry: RankingEntry; onShow: (e: RankingEntry, s: Section) => void }) {
  return (
    <Card shadow={6} className="flex h-full flex-col gap-4 p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-mono text-[13px] font-bold text-ember-ink">#{e.rank}</span>
          <h3 className="m-0 break-words font-display text-[26px] font-extrabold leading-tight tracking-[-0.02em]">{e.name}</h3>
        </div>
        <span className="font-display text-[48px] font-extrabold leading-none tabular-nums" aria-label={`Overall score ${e.overall}`}>
          {e.overall}
        </span>
      </div>
      <ScoreBars entry={e} />
      {e.adjusted.length > 0 && <p className="m-0 font-mono text-[11px] text-muted">* adjusted by Forge10 after a human review</p>}
      <p className="m-0 text-[15px] leading-[1.5]">
        <strong>Strengths:</strong> {e.strengths}
      </p>
      <p className="m-0 text-[15px] leading-[1.5]">
        <strong>Watch out:</strong> {e.watch_out}
      </p>
      <p className="m-0 rounded-btn bg-paper-2 p-3 text-[15px] leading-[1.5]">
        <strong>Ask in interview:</strong> {e.ask_in_interview}
      </p>
      <p className="m-0 mt-auto flex flex-wrap items-center gap-x-2 gap-y-1">
        <a href={e.repo_url} target="_blank" rel="noreferrer" className={linkCls}>
          Code<span className="sr-only"> of {e.name} (opens GitHub)</span>
        </a>
        <span aria-hidden="true" className="text-stone">
          ·
        </span>
        <button type="button" className={linkCls} onClick={() => onShow(e, 'transcript')}>
          Transcript<span className="sr-only"> of {e.name}</span>
        </button>
        <span aria-hidden="true" className="text-stone">
          ·
        </span>
        <button type="button" className={linkCls} onClick={() => onShow(e, 'scores')}>
          Full scores<span className="sr-only"> of {e.name}</span>
        </button>
      </p>
    </Card>
  );
}

function RestTable({ rows, onShow }: { rows: RankingEntry[]; onShow: (e: RankingEntry, s: Section) => void }) {
  return (
    <div className="hidden overflow-hidden rounded-card border-2 border-ink bg-card md:block">
      <table className="w-full border-collapse text-[15px]">
        <thead className="bg-ink text-paper">
          <tr className="font-mono text-[13px]">
            <th scope="col" className="px-4 py-3 text-left font-bold">
              #
            </th>
            <th scope="col" className="px-4 py-3 text-left font-bold">
              Candidate
            </th>
            <th scope="col" className="px-3 py-3 text-right font-bold">
              Score
            </th>
            {SCORE_FIELDS.map((k) => (
              <th key={k} scope="col" className="px-3 py-3 text-right font-bold">
                {SHORT_LABEL[k]}
              </th>
            ))}
            <th scope="col" className="px-4 py-3 text-left font-bold">
              Note
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.submission_id} className="border-t border-hairline">
              <td className="px-4 py-3 font-mono tabular-nums">{r.rank}</td>
              <td className="px-4 py-3">
                <button type="button" className="text-left font-bold underline decoration-hairline underline-offset-4 hover:decoration-ink" onClick={() => onShow(r, 'scores')}>
                  {r.name}
                </button>
              </td>
              <td className="px-3 py-3 text-right font-bold tabular-nums">{r.overall}</td>
              {SCORE_FIELDS.map((k) => (
                <td key={k} className="px-3 py-3 text-right tabular-nums">
                  {r.scores[k]}
                  {r.adjusted.includes(k) && <span className="text-ember-ink">*</span>}
                </td>
              ))}
              <td className="px-4 py-3 text-body">{r.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Phones: the table becomes a list, so nothing scrolls sideways. */
function RestList({ rows, onShow }: { rows: RankingEntry[]; onShow: (e: RankingEntry, s: Section) => void }) {
  return (
    <ol className="m-0 flex list-none flex-col gap-3 p-0 md:hidden">
      {rows.map((r) => (
        <li key={r.submission_id}>
          <button type="button" onClick={() => onShow(r, 'scores')} className="flex w-full flex-col gap-1.5 rounded-card border-2 border-ink bg-card p-4 text-left">
            <span className="flex w-full items-baseline justify-between gap-3">
              <span className="font-bold">
                <span className="mr-2 font-mono text-[13px] text-muted">#{r.rank}</span>
                {r.name}
              </span>
              <span className="font-display text-[24px] font-extrabold tabular-nums">{r.overall}</span>
            </span>
            <span className="font-mono text-[12px] text-muted">{SCORE_FIELDS.map((k) => `${SHORT_LABEL[k]} ${r.scores[k]}`).join(' · ')}</span>
            <span className="text-[14px] text-body">{r.note}</span>
          </button>
        </li>
      ))}
    </ol>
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

function CandidateDrawer({ entry: e, section }: { entry: RankingEntry; section: Section }) {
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
                      <div key={label} className="flex min-w-0 flex-col gap-1 rounded-btn border-2 border-ink bg-card p-2 sm:p-3">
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
