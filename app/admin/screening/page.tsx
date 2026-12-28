'use client';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, ArrowLeft, ExternalLink, FileText, Play, RotateCw, Send } from 'lucide-react';
import { supabase, friendlyDbError, type Enums, type Tables } from '@/lib/supabase';
import { overallScore, preInterviewScore } from '@/lib/scoring';
import { formatDate, uuidParam } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/toast';
import { RequireRole } from '@/components/forge/RequireRole';
import { Card, Container, Eyebrow, PageTitle } from '@/components/forge/bits';
import { InterviewReport, INTERVIEW_TONE, type InterviewSummary } from '@/components/forge/InterviewReport';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/forge/states';

const FIELDS = [
  { key: 'code_quality', label: 'Code quality' },
  { key: 'problem_solving', label: 'Problem solving' },
  { key: 'tests_docs', label: 'Tests & docs' },
] as const;
type CodeKey = (typeof FIELDS)[number]['key'];
type FieldKey = CodeKey | 'interview';
type Scores = Partial<Record<FieldKey, number>>;
const OVERRIDE_FIELDS: { key: FieldKey; label: string }[] = [...FIELDS, { key: 'interview', label: 'Interview' }];

type ResumeFit = { skills_found: string[]; relevant_projects: string[]; fit_notes: string; flags: string[] };
type Manifest = {
  sha: string;
  branch: string;
  files: { path: string; bytes: number }[];
  skipped: { path: string; reason: string }[];
  truncated: boolean;
  total_bytes: number;
  identity_redactions: number;
};
type Screening = Omit<Tables<'screenings'>, 'resume_fit' | 'code_scores' | 'repo_manifest'> & {
  resume_fit: ResumeFit | null;
  code_scores: Scores | null;
  repo_manifest: Manifest | null;
};
type Override = Tables<'score_overrides'>;
type Row = {
  id: string;
  status: Enums<'submission_status'>;
  repo_url: string;
  resume_path: string | null;
  created_at: string;
  name: string;
  github: string;
  screening: Screening | null;
  overrides: Override[];
  effective: Scores;
  overridden: Set<FieldKey>;
  sortScore: number | null;
  overall: number | null;
  interview: InterviewSummary | null;
  jobError: string | null;
};
type Progress = {
  batch_id?: string;
  total: number;
  done: number;
  failed: number;
  queued: number;
  running: number;
  current?: string | null;
  next_run_after?: string | null;
  errors?: { submission_id: string; error: string | null }[];
  /** computed client-side when fetched */
  waitSecs?: number;
};
type RoleInfo = { id: string; title: string; status: Enums<'role_status'>; company: string };

function effectiveScores(base: Scores | null, overrides: Override[]): { scores: Scores; overridden: Set<FieldKey> } {
  const scores: Scores = { ...(base ?? {}) };
  const overridden = new Set<FieldKey>();
  // overrides arrive newest first: the first one per field wins
  for (const o of overrides) {
    const f = o.field as FieldKey;
    if (!OVERRIDE_FIELDS.some((x) => x.key === f) || overridden.has(f)) continue;
    scores[f] = o.new_value;
    overridden.add(f);
  }
  return { scores, overridden };
}

const STATUS_TONE: Record<Enums<'submission_status'>, 'neutral' | 'ink' | 'ember' | 'ok' | 'warn' | 'bad' | 'muted'> = {
  submitted: 'neutral',
  screening: 'warn',
  screened: 'ok',
  flagged: 'bad',
  invited: 'ember',
  interviewed: 'ink',
  shortlisted: 'ok',
  rejected: 'muted',
};

function ScreeningInner() {
  const roleId = uuidParam(useSearchParams().get('role'));
  const [role, setRole] = useState<{ status: 'loading' | 'error' | 'missing' | 'ready'; data?: RoleInfo }>({ status: 'loading' });
  const [rows, setRows] = useState<{ status: 'loading' | 'error' | 'ready'; data: Row[] }>({ status: 'loading', data: [] });
  const [progress, setProgress] = useState<Progress | null>(null);
  const [running, setRunning] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const lastDone = useRef(-1);

  const loadRole = useCallback(async () => {
    if (!roleId) return setRole({ status: 'missing' });
    const { data, error } = await supabase().from('roles').select('id, title, status, companies(name)').eq('id', roleId).maybeSingle();
    if (error) return setRole({ status: 'error' });
    if (!data) return setRole({ status: 'missing' });
    setRole({ status: 'ready', data: { id: data.id, title: data.title, status: data.status, company: (data.companies as { name: string } | null)?.name ?? '' } });
  }, [roleId]);

  const loadRows = useCallback(
    async (quiet = false) => {
      if (!roleId) return;
      if (!quiet) setRows({ status: 'loading', data: [] });
      const sb = supabase();
      const { data: subs, error } = await sb
        .from('submissions')
        .select('id, status, repo_url, resume_path, created_at, builders(full_name, github_username), challenges!inner(role_id)')
        .eq('challenges.role_id', roleId)
        .order('created_at');
      if (error) return setRows({ status: 'error', data: [] });
      const ids = (subs ?? []).map((s) => s.id);
      const [sc, ov, jobs, iv] = ids.length
        ? await Promise.all([
            sb.from('screenings').select('*').in('submission_id', ids),
            sb.from('score_overrides').select('*').in('submission_id', ids).order('created_at', { ascending: false }),
            sb.from('jobs').select('ref_id, status, last_error, created_at').eq('type', 'screen').in('ref_id', ids).order('created_at', { ascending: false }),
            sb.rpc('role_interviews', { p_role_id: roleId }),
          ])
        : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
      if (sc.error || ov.error || jobs.error || iv.error) return setRows({ status: 'error', data: [] });

      const list: Row[] = (subs ?? []).map((s) => {
        const screening = ((sc.data ?? []) as unknown as Screening[]).find((x) => x.submission_id === s.id) ?? null;
        const overrides = (ov.data ?? []).filter((o) => o.submission_id === s.id);
        const interview = ((iv.data ?? []) as unknown as InterviewSummary[]).find((x) => x.submission_id === s.id) ?? null;
        const base: Scores = { ...(screening?.code_scores ?? {}) };
        if (interview?.status === 'completed' && interview.scores) base.interview = interview.scores.interview;
        const { scores, overridden } = effectiveScores(base, overrides);
        const complete = FIELDS.every((f) => typeof scores[f.key] === 'number');
        const job = (jobs.data ?? []).find((j) => j.ref_id === s.id);
        const b = s.builders as { full_name: string; github_username: string } | null;
        return {
          id: s.id,
          status: s.status,
          repo_url: s.repo_url,
          resume_path: s.resume_path,
          created_at: s.created_at,
          name: b?.full_name ?? 'Unknown builder',
          github: b?.github_username ?? '',
          screening,
          overrides,
          effective: scores,
          overridden,
          sortScore: complete ? preInterviewScore(scores as Required<Scores>) : null,
          overall: complete && typeof scores.interview === 'number' ? overallScore(scores as Required<Scores>) : null,
          interview,
          jobError: job?.status === 'failed' ? job.last_error : null,
        };
      });
      list.sort((a, b) => (b.sortScore ?? -1) - (a.sortScore ?? -1) || a.created_at.localeCompare(b.created_at));
      setRows({ status: 'ready', data: list });
    },
    [roleId],
  );

  const loadProgress = useCallback(async () => {
    if (!roleId) return null;
    const { data, error } = await supabase().rpc('screening_progress', { p_role_id: roleId });
    if (error) return null;
    const raw = data as unknown as Progress;
    const p = { ...raw, waitSecs: raw.next_run_after ? Math.max(0, Math.round((new Date(raw.next_run_after).getTime() - Date.now()) / 1000)) : 0 };
    setProgress(p);
    return p;
  }, [roleId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    loadRole();
    loadRows();
    loadProgress();
  }, [loadRole, loadRows, loadProgress]);

  const active = !!progress && progress.queued + progress.running > 0;

  // Poll every 3 s while a batch is active; refresh the table whenever another job finishes.
  useEffect(() => {
    if (!active) return;
    const t = setInterval(async () => {
      const p = await loadProgress();
      if (p && p.done + p.failed !== lastDone.current) {
        lastDone.current = p.done + p.failed;
        loadRows(true);
      }
    }, 3000);
    return () => clearInterval(t);
  }, [active, loadProgress, loadRows]);

  async function runScreening() {
    if (!roleId) return;
    setRunning(true);
    const { data, error } = await supabase().rpc('enqueue_screening', { p_role_id: roleId });
    setRunning(false);
    if (error) return toast.error(friendlyDbError(error));
    const queued = (data as { queued: number }).queued;
    if (queued === 0) toast('Nothing new to screen. Every submission is already screened or in the queue.');
    else toast.success(`Queued ${queued} submission${queued === 1 ? '' : 's'} for screening`);
    lastDone.current = -1;
    await Promise.all([loadProgress(), loadRows(true)]);
  }

  const pending = useMemo(() => rows.data.filter((r) => r.status === 'submitted').length, [rows.data]);
  const invitable = useMemo(() => rows.data.filter((r) => r.status === 'screened').length, [rows.data]);
  const [topN, setTopN] = useState('5');
  const [inviting, setInviting] = useState(false);

  async function inviteTop() {
    if (!roleId) return;
    const n = Number(topN);
    if (!Number.isInteger(n) || n < 1 || n > 50) return toast.error('Choose a number from 1 to 50.');
    setInviting(true);
    const { data, error } = await supabase().rpc('invite_top', { p_role_id: roleId, p_n: n });
    setInviting(false);
    if (error) return toast.error(friendlyDbError(error));
    toast.success(data ? `Invited ${data} builder${data === 1 ? '' : 's'}. Their questions are being prepared.` : 'No screened, unflagged submissions left to invite.');
    await loadRows(true);
  }
  const openRow = rows.data.find((r) => r.id === openId) ?? null;

  if (role.status === 'loading') return <PageSkeleton cards={2} />;
  if (role.status === 'error') return <ErrorState title="Could not load this role" onRetry={loadRole} />;
  if (role.status === 'missing' || !role.data) return <EmptyState as="h1" title="Role not found" body="Pick a role from the admin page." />;

  const p = progress;
  const finished = p ? p.done + p.failed : 0;
  const waitSecs = p?.waitSecs ?? 0;

  return (
    <div className="flex flex-col gap-8">
      <Link href="/admin" className="inline-flex w-fit items-center gap-1 font-mono text-[13px] font-bold uppercase tracking-[0.04em] no-underline hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> Admin
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <Eyebrow>Screening · {role.data.company}</Eyebrow>
          <PageTitle>{role.data.title}</PageTitle>
          <Link href={`/admin/shortlist?role=${role.data.id}`} className="w-fit font-mono text-[13px] font-bold underline">
            Shortlist report
          </Link>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {invitable > 0 && (
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void inviteTop();
              }}
            >
              <label className="flex flex-col gap-1 font-mono text-[11px] font-bold uppercase tracking-[0.04em]">
                Top
                <Input className="w-16" inputMode="numeric" value={topN} onChange={(e) => setTopN(e.target.value.replace(/[^\d]/g, '').slice(0, 2))} aria-label="How many to invite" />
              </label>
              <Button type="submit" variant="secondary" size="lg" disabled={inviting}>
                <Send aria-hidden="true" /> {inviting ? 'Inviting…' : 'Invite to interview'}
              </Button>
            </form>
          )}
          <Button variant="ember" size="lg" onClick={runScreening} disabled={running || active || pending === 0}>
            <Play aria-hidden="true" /> {running ? 'Queuing…' : pending > 0 ? `Run screening (${pending})` : 'Run screening'}
          </Button>
        </div>
      </div>
      {invitable > 0 && <p className="-mt-5 m-0 text-[13px] text-muted">Invite to interview takes the top screened submissions by code score (flagged ones only one at a time, from their detail).</p>}

      {p && p.total > 0 && (
        <Card shadow={4} className="flex flex-col gap-3 p-5" aria-live="polite">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="m-0 font-display text-[20px] font-extrabold">
              {active ? `Screening ${Math.min(finished + 1, p.total)} / ${p.total}` : `Last run: ${p.done} / ${p.total} screened`}
            </p>
            <span className="font-mono text-[12px] text-muted">
              {p.done} done · {p.running} running · {p.queued} queued{p.failed ? ` · ${p.failed} failed` : ''}
            </span>
          </div>
          <Progress value={p.total ? (finished / p.total) * 100 : 0} aria-label="Screening progress" />
          {active && p.running === 0 && waitSecs > 0 && (
            <p className="m-0 text-[14px] text-muted">Waiting for the free-tier AI limit to reset (about {waitSecs}s). The queue resumes on its own.</p>
          )}
          {!active && p.failed > 0 && (
            <p className="m-0 flex items-start gap-2 text-[14px]">
              <AlertTriangle className="mt-[2px] size-4 shrink-0" aria-hidden="true" />
              {p.failed} failed after 3 attempts. They are back in the queue as “submitted”: press Run screening to retry.
            </p>
          )}
        </Card>
      )}

      {rows.status === 'loading' && <PageSkeleton cards={1} />}
      {rows.status === 'error' && <ErrorState title="Could not load submissions" onRetry={() => loadRows()} />}
      {rows.status === 'ready' && rows.data.length === 0 && <EmptyState title="No submissions yet" body="Submissions appear here as builders submit their repos." />}
      {rows.status === 'ready' && rows.data.length > 0 && (
        <>
          {/* Desktop table */}
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Builder</TableHead>
                  <TableHead>Status</TableHead>
                  {FIELDS.map((f) => (
                    <TableHead key={f.key} className="w-[150px]">
                      {f.label}
                    </TableHead>
                  ))}
                  <TableHead className="text-right">Code score</TableHead>
                  <TableHead>Interview</TableHead>
                  <TableHead className="text-right">Overall</TableHead>
                  <TableHead className="text-right">Flags</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.data.map((r) => (
                  <TableRow key={r.id} className="cursor-pointer hover:bg-paper-2" onClick={() => setOpenId(r.id)}>
                    <TableCell>
                      <button type="button" className="text-left font-bold underline" onClick={() => setOpenId(r.id)}>
                        {r.name}
                      </button>
                      <span className="block font-mono text-[12px] text-muted">@{r.github}</span>
                    </TableCell>
                    <TableCell>
                      <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge>
                      {r.jobError && <span className="mt-1 block max-w-[180px] truncate text-[12px] text-ember-ink" title={r.jobError}>{r.jobError}</span>}
                    </TableCell>
                    {FIELDS.map((f) => (
                      <TableCell key={f.key}>
                        <ScoreBar value={r.effective[f.key]} overridden={r.overridden.has(f.key)} label={f.label} />
                      </TableCell>
                    ))}
                    <TableCell className="text-right font-mono text-[15px] font-bold tabular-nums">{r.sortScore ?? '—'}</TableCell>
                    <TableCell>
                      <InterviewCell row={r} />
                    </TableCell>
                    <TableCell className="text-right font-mono text-[15px] font-bold tabular-nums">{r.overall ?? '—'}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {r.screening?.red_flags.length ? <Badge tone="bad">{r.screening.red_flags.length}</Badge> : <span className="text-muted">0</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="mt-2 text-[13px] text-muted">Code score = code quality 30 · problem solving 30 · tests & docs 15, scaled to 100. Used for sorting only. Overall = the same parts plus the interview at 25%.</p>
          </div>

          {/* Phone cards */}
          <ul className="m-0 flex list-none flex-col gap-3 p-0 md:hidden">
            {rows.data.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setOpenId(r.id)} className="flex w-full flex-col gap-3 rounded-card border-2 border-line bg-card p-4 text-left">
                  <div className="flex w-full items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="block truncate font-bold">{r.name}</span>
                      <span className="block truncate font-mono text-[12px] text-muted">@{r.github}</span>
                    </div>
                    <span className="font-mono text-[20px] font-bold tabular-nums">{r.sortScore ?? '—'}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge>
                    {!!r.screening?.red_flags.length && <Badge tone="bad">{r.screening.red_flags.length} flags</Badge>}
                    <InterviewCell row={r} />
                    {r.overall !== null && <Badge tone="ink">Overall {r.overall}</Badge>}
                  </div>
                  {r.screening?.code_scores && (
                    <div className="flex w-full flex-col gap-2">
                      {FIELDS.map((f) => (
                        <div key={f.key} className="grid grid-cols-[110px_1fr] items-center gap-2 text-[13px]">
                          <span>{f.label}</span>
                          <ScoreBar value={r.effective[f.key]} overridden={r.overridden.has(f.key)} label={f.label} />
                        </div>
                      ))}
                    </div>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <Dialog open={!!openRow} onOpenChange={(o) => !o && setOpenId(null)}>
        {openRow && (
          <DetailDialog
            row={openRow}
            onChanged={async () => {
              await Promise.all([loadRows(true), loadProgress()]);
            }}
          />
        )}
      </Dialog>
    </div>
  );
}

function InterviewCell({ row }: { row: Row }) {
  const i = row.interview;
  if (!i) return <span className="text-[13px] text-muted">—</span>;
  const score = row.effective.interview;
  return (
    <span className="inline-flex items-center gap-2">
      <Badge tone={INTERVIEW_TONE[i.status]}>{i.status === 'scheduled' ? (i.ready ? 'invited' : 'preparing') : i.status.replace('_', ' ')}</Badge>
      {typeof score === 'number' && <span className="font-mono text-[15px] font-bold tabular-nums">{score}</span>}
    </span>
  );
}

function ScoreBar({ value, overridden, label }: { value?: number; overridden?: boolean; label: string }) {
  if (typeof value !== 'number') return <span className="text-muted">—</span>;
  return (
    <div className="flex items-center gap-2">
      <Progress value={value} className="h-2.5 min-w-[60px] flex-1" aria-label={`${label}: ${value}`} />
      <span className="w-7 text-right font-mono text-[13px] font-bold tabular-nums">{value}</span>
      {overridden && (
        <span className="font-mono text-[10px] font-bold uppercase text-ember-ink" title="Changed by an admin">
          edited
        </span>
      )}
    </div>
  );
}

function List({ title, items, empty }: { title: string; items: string[]; empty?: string }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="m-0 font-mono text-[12px] font-bold uppercase tracking-[0.06em] text-ember-ink">{title}</h3>
      {items.length === 0 ? (
        <p className="m-0 text-[14px] text-muted">{empty ?? 'None'}</p>
      ) : (
        <ul className="m-0 flex flex-col gap-1 pl-5 text-[15px] leading-[1.5]">
          {items.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DetailDialog({ row, onChanged }: { row: Row; onChanged: () => Promise<void> }) {
  const s = row.screening;
  const [field, setField] = useState<FieldKey>('code_quality');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [rerunning, setRerunning] = useState(false);

  async function openResume() {
    if (!row.resume_path) return;
    const { data, error } = await supabase().storage.from('resumes').createSignedUrl(row.resume_path, 60);
    if (error || !data) return toast.error('Could not open the resume.');
    window.open(data.signedUrl, '_blank', 'noopener');
  }

  async function saveOverride(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const n = Number(value);
    if (value.trim() === '' || !Number.isInteger(n) || n < 0 || n > 100) errs.value = 'Enter a whole number from 0 to 100.';
    if (reason.trim().length < 10) errs.reason = 'Explain the change in at least 10 characters.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    const { error } = await supabase().rpc('override_score', { p_submission_id: row.id, p_field: field, p_value: n, p_reason: reason.trim() });
    setSaving(false);
    if (error) return toast.error(friendlyDbError(error));
    toast.success('Score updated');
    setValue('');
    setReason('');
    await onChanged();
  }

  async function rerun() {
    setRerunning(true);
    const { error } = await supabase().rpc('rescreen_submission', { p_submission_id: row.id });
    setRerunning(false);
    if (error) return toast.error(friendlyDbError(error));
    toast.success('Re-screening queued');
    await onChanged();
  }

  const m = s?.repo_manifest;
  return (
    <DialogContent className="max-w-[760px]">
      <div className="flex flex-col gap-1">
        <DialogTitle>{row.name}</DialogTitle>
        <DialogDescription>
          @{row.github} · submitted {formatDate(row.created_at)} · <Badge tone={STATUS_TONE[row.status]}>{row.status}</Badge>
        </DialogDescription>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="secondary" size="sm">
          <a href={row.repo_url} target="_blank" rel="noreferrer">
            <ExternalLink aria-hidden="true" /> Repo
          </a>
        </Button>
        {row.resume_path && (
          <Button variant="secondary" size="sm" onClick={openResume}>
            <FileText aria-hidden="true" /> Resume
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={rerun} disabled={rerunning || row.status === 'screening'}>
          <RotateCw aria-hidden="true" /> {rerunning ? 'Queuing…' : 'Re-run screening'}
        </Button>
      </div>

      <Tabs defaultValue={row.interview ? 'interview' : 'code'} className="flex flex-col gap-4">
        <TabsList>
          <TabsTrigger value="code">Code</TabsTrigger>
          <TabsTrigger value="interview">Interview{row.interview ? ` · ${row.interview.status.replace('_', ' ')}` : ''}</TabsTrigger>
        </TabsList>
        <TabsContent value="code" className="flex flex-col gap-5">
      {row.jobError && (
        <p className="m-0 rounded-btn border-2 border-line bg-bad/40 p-3 text-[14px]">
          Last attempt failed: {row.jobError}
        </p>
      )}

      {!s ? (
        <p className="m-0 text-[15px] text-muted">{row.status === 'screening' ? 'Being screened right now…' : 'Not screened yet.'}</p>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {FIELDS.map((f) => (
              <div key={f.key} className="flex min-w-0 flex-col gap-1 rounded-btn border-2 border-line p-2 sm:p-3">
                <span className="font-mono text-[10px] font-bold uppercase leading-tight tracking-[0.04em] text-muted sm:text-[11px]">{f.label}</span>
                <span className="font-display text-[24px] font-extrabold tabular-nums sm:text-[28px]">
                  {row.effective[f.key] ?? '—'}
                  {row.overridden.has(f.key) && (
                    <span className="block font-mono text-[11px] text-ember-ink sm:ml-2 sm:inline sm:align-middle">AI said {s.code_scores?.[f.key] ?? '—'}</span>
                  )}
                </span>
              </div>
            ))}
          </div>
          {s.code_summary && <p className="m-0 whitespace-pre-line text-[16px] leading-[1.55]">{s.code_summary}</p>}
          <div className="grid gap-5 sm:grid-cols-2">
            <List title="Strengths" items={s.strengths} />
            <List title="Weaknesses" items={s.weaknesses} />
          </div>
          <List title="Probe points for the interview" items={s.probe_points} />
          <List title="Red flags" items={s.red_flags} empty="None" />

          {s.resume_fit && (
            <section className="flex flex-col gap-3 rounded-card border-2 border-dashed border-stone p-4">
              <h3 className="m-0 font-mono text-[12px] font-bold uppercase tracking-[0.06em]">Resume fit · context only, never scored</h3>
              <p className="m-0 text-[15px] leading-[1.5]">{s.resume_fit.fit_notes}</p>
              {s.resume_fit.skills_found.length > 0 && (
                <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                  {s.resume_fit.skills_found.map((k) => (
                    <li key={k} className="rounded-chip border-2 border-hairline bg-paper px-2 py-[2px] font-mono text-[12px] font-bold">
                      {k}
                    </li>
                  ))}
                </ul>
              )}
              <List title="Relevant projects" items={s.resume_fit.relevant_projects} />
              <List title="Resume flags" items={s.resume_fit.flags} />
              <p className="m-0 font-mono text-[11px] text-muted">{s.resume_redactions} personal details redacted before the AI read it</p>
            </section>
          )}

          {s.model && <p className="m-0 font-mono text-[11px] text-muted">Model: {s.model}</p>}

          {m && (
            <details className="rounded-btn border-2 border-hairline p-3">
              <summary className="cursor-pointer font-mono text-[12px] font-bold uppercase tracking-[0.04em]">
                Files reviewed: {m.files.length} ({Math.round(m.total_bytes / 1024)} KB) · skipped {m.skipped.length}
              </summary>
              <div className="mt-3 flex flex-col gap-3 text-[13px]">
                <p className="m-0 font-mono text-muted">
                  {m.branch} @ {m.sha.slice(0, 7)} · {m.identity_redactions} identity redactions{m.truncated ? ' · tree truncated' : ''}
                </p>
                <ul className="m-0 flex flex-col gap-1 pl-5 font-mono">
                  {m.files.map((f) => (
                    <li key={f.path} className="break-all">
                      {f.path} <span className="text-muted">({f.bytes} B)</span>
                    </li>
                  ))}
                </ul>
                {m.skipped.length > 0 && (
                  <ul className="m-0 flex flex-col gap-1 pl-5 font-mono text-muted">
                    {m.skipped.slice(0, 50).map((f) => (
                      <li key={f.path} className="break-all">
                        {f.path}: {f.reason}
                      </li>
                    ))}
                    {m.skipped.length > 50 && <li>…and {m.skipped.length - 50} more</li>}
                  </ul>
                )}
              </div>
            </details>
          )}

          <section className="flex flex-col gap-3 border-t-2 border-hairline pt-4">
            <h3 className="m-0 font-mono text-[12px] font-bold uppercase tracking-[0.06em]">Override a score</h3>
            <form className="flex flex-col gap-4" onSubmit={saveOverride} noValidate>
              <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
                <Field id="ov-field" label="Score">
                  <Select value={field} onValueChange={(v) => setField(v as FieldKey)}>
                    <SelectTrigger id="ov-field">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {OVERRIDE_FIELDS.filter((f) => f.key !== 'interview' || typeof row.effective.interview === 'number').map((f) => (
                        <SelectItem key={f.key} value={f.key}>
                          {f.label} (now {row.effective[f.key] ?? '—'})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field id="ov-value" label="New value" error={errors.value}>
                  <Input
                    id="ov-value"
                    inputMode="numeric"
                    value={value}
                    onChange={(e) => setValue(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
                    aria-invalid={!!errors.value}
                    aria-describedby={errors.value ? 'ov-value-error' : undefined}
                  />
                </Field>
              </div>
              <Field id="ov-reason" label="Reason" hint="Kept in the audit trail." error={errors.reason}>
                <Textarea
                  id="ov-reason"
                  rows={2}
                  maxLength={1000}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  aria-invalid={!!errors.reason}
                  aria-describedby={errors.reason ? 'ov-reason-error' : 'ov-reason-hint'}
                />
              </Field>
              <div>
                <Button type="submit" disabled={saving}>
                  {saving ? 'Saving…' : 'Save override'}
                </Button>
              </div>
            </form>
            {row.overrides.length > 0 && (
              <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[14px]">
                {row.overrides.map((o) => (
                  <li key={o.id} className="rounded-btn border-2 border-hairline p-3">
                    <span className="font-mono text-[12px] font-bold">
                      {OVERRIDE_FIELDS.find((f) => f.key === o.field)?.label ?? o.field}: {o.old_value ?? '—'} → {o.new_value}
                    </span>
                    <span className="ml-2 font-mono text-[11px] text-muted">{new Date(o.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    <p className="m-0 mt-1">{o.reason}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
        </TabsContent>
        <TabsContent value="interview">
          <InterviewReport
            submissionId={row.id}
            submissionStatus={row.status}
            summary={row.interview}
            effectiveInterview={row.effective.interview}
            onChanged={onChanged}
          />
        </TabsContent>
      </Tabs>
    </DialogContent>
  );
}

export default function AdminScreeningPage() {
  return (
    <RequireRole roles={['admin']}>
      <Container className="py-8 sm:py-10">
        <Suspense fallback={<PageSkeleton cards={2} />}>
          <ScreeningInner />
        </Suspense>
      </Container>
    </RequireRole>
  );
}
