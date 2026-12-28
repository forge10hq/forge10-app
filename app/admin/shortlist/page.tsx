'use client';
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, Copy, EyeOff, Hammer, Lock, Send } from 'lucide-react';
import { friendlyDbError, supabase, type Tables } from '@/lib/supabase';
import { formatDate, uuidParam } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { RequireRole } from '@/components/forge/RequireRole';
import { Card, Container, Eyebrow, PageTitle } from '@/components/forge/bits';
import { EmptyState, ErrorState, Forging, PageSkeleton } from '@/components/forge/states';
import { RoleStatusChip } from '@/components/forge/StatusChip';
import { IntroRequests } from '@/components/shortlist/IntroRequests';
import { ShortlistReport, type ShortlistData } from '@/components/forge/ShortlistReport';

type RoleInfo = {
  id: string;
  title: string;
  status: Tables<'roles'>['status'];
  company: string;
  challenge: { id: string; title: string; time_limit_hours: number } | null;
};
type Shortlist = ShortlistData & { version: number; model: string | null; last_error: string | null; report_md: string | null };
type FeedbackRow = { submission_id: string; name: string; strengths: string[]; improvement: string; released_at: string | null; model: string | null };
type Confirm = 'publish' | 'unpublish' | 'close' | null;

const POLL_MS = 4000;

function AdminShortlist() {
  const params = useSearchParams();
  const roleId = uuidParam(params.get('role'));
  const [state, setState] = useState<{ status: 'loading' | 'error' | 'missing' | 'ready'; role?: RoleInfo }>({ status: 'loading' });
  const [list, setList] = useState<Shortlist | null>(null);
  const [building, setBuilding] = useState(false);
  const [feedback, setFeedback] = useState<{ rows: FeedbackRow[]; screened: number }>({ rows: [], screened: 0 });
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);

  const loadReport = useCallback(async (role: RoleInfo) => {
    const sb = supabase();
    const [l, jobs, fb, screened] = await Promise.all([
      sb.from('shortlists').select('funnel, ranking, generated_at, published, published_at, version, model, last_error, report_md').eq('role_id', role.id).maybeSingle(),
      sb.from('jobs').select('id').eq('role_id', role.id).in('type', ['build_report', 'write_feedback']).in('status', ['queued', 'running']),
      role.challenge
        ? sb
            .from('feedback')
            .select('submission_id, strengths, improvement, released_at, model, submissions!inner(challenge_id, builders(full_name))')
            .eq('submissions.challenge_id', role.challenge.id)
        : Promise.resolve({ data: [], error: null }),
      role.challenge
        ? sb.from('screenings').select('submission_id, submissions!inner(challenge_id)', { count: 'exact', head: true }).eq('submissions.challenge_id', role.challenge.id)
        : Promise.resolve({ count: 0, error: null }),
    ]);
    if (l.error || jobs.error || fb.error) throw new Error('load failed');
    setList(l.data as unknown as Shortlist | null);
    setBuilding((jobs.data ?? []).length > 0);
    const rows = ((fb.data ?? []) as unknown as Array<Omit<FeedbackRow, 'name'> & { submissions: { builders: { full_name: string | null } | null } }>)
      .map((r) => ({ ...r, name: r.submissions?.builders?.full_name ?? 'Builder' }))
      .sort((a, b) => a.name.localeCompare(b.name));
    setFeedback({ rows, screened: screened.count ?? 0 });
  }, []);

  const load = useCallback(async () => {
    if (!roleId) return setState({ status: 'missing' });
    setState((s) => (s.role ? s : { status: 'loading' }));
    const { data, error } = await supabase()
      .from('roles')
      .select('id, title, status, companies(name), challenges(id, title, time_limit_hours, status)')
      .eq('id', roleId)
      .maybeSingle();
    if (error) return setState({ status: 'error' });
    if (!data) return setState({ status: 'missing' });
    const ch = [data.challenges].flat().filter(Boolean) as Array<{ id: string; title: string; time_limit_hours: number; status: string }>;
    const role: RoleInfo = {
      id: data.id,
      title: data.title,
      status: data.status,
      company: (data.companies as { name: string } | null)?.name ?? '',
      challenge: ch.find((c) => c.status === 'approved') ?? ch[0] ?? null,
    };
    try {
      await loadReport(role);
      setState({ status: 'ready', role });
    } catch {
      setState({ status: 'error' });
    }
  }, [roleId, loadReport]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);

  // Poll while the worker writes the report and the feedback.
  useEffect(() => {
    if (!building) return;
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [building, load]);

  async function act(name: 'build_shortlist' | 'publish_shortlist' | 'unpublish_shortlist' | 'close_role', ok: string) {
    if (!state.role) return;
    setBusy(true);
    const { error } = await supabase().rpc(name, { p_role_id: state.role.id });
    setBusy(false);
    setConfirm(null);
    if (error) return toast.error(friendlyDbError(error));
    toast.success(ok);
    await load();
  }

  if (state.status === 'loading') return <PageSkeleton cards={3} />;
  if (state.status === 'error') return <ErrorState title="Could not load this shortlist" onRetry={load} />;
  if (state.status === 'missing' || !state.role) return <EmptyState as="h1" title="Role not found" body="Pick a role from the admin page." />;

  const role = state.role;
  const closed = role.status === 'closed';
  const published = !!list?.published;
  const hasReport = !!list?.ranking?.length;
  const released = feedback.rows.filter((r) => r.released_at).length;

  return (
    <div className="flex flex-col gap-8">
      <Link href="/admin" className="inline-flex w-fit items-center gap-1 font-mono text-[13px] font-bold uppercase tracking-[0.04em] no-underline hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> Admin
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <Eyebrow>Shortlist · {role.company}</Eyebrow>
          <PageTitle className="break-words">{role.title}</PageTitle>
          <div className="flex flex-wrap items-center gap-2">
            <RoleStatusChip status={role.status} />
            <Link href={`/admin/screening?role=${role.id}`} className="font-mono text-[13px] font-bold underline">
              Screening and interviews
            </Link>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          {!published && (
            <Button variant={hasReport ? 'secondary' : 'ember'} size="lg" disabled={busy || building} onClick={() => act('build_shortlist', 'Report queued')}>
              <Hammer aria-hidden="true" /> {building ? 'Building…' : hasReport ? 'Rebuild report' : 'Build report'}
            </Button>
          )}
          {hasReport && !published && (
            <Button variant="ember" size="lg" disabled={busy || building} onClick={() => setConfirm('publish')}>
              <Send aria-hidden="true" /> Publish to company
            </Button>
          )}
          {published && !closed && (
            <>
              <Button variant="secondary" size="lg" disabled={busy} onClick={() => setConfirm('unpublish')}>
                <EyeOff aria-hidden="true" /> Unpublish
              </Button>
              <Button variant="primary" size="lg" disabled={busy || building} onClick={() => setConfirm('close')}>
                <Lock aria-hidden="true" /> Close role & release feedback
              </Button>
            </>
          )}
        </div>
      </div>

      <Card shadow={4} className="flex flex-col gap-2 p-5" aria-live="polite">
        {building ? (
          <Forging label="Writing the report and builder feedback" />
        ) : !list || !hasReport ? (
          <p className="m-0 text-[15px]">
            No report yet. <strong>Build report</strong> ranks every interviewed candidate with the scoring formula (overrides included), keeps the top 10, and
            writes the lines for each. Candidates who could not explain their own code are never shortlisted.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {closed ? (
              <Badge tone="ink">Closed · feedback released</Badge>
            ) : published ? (
              <Badge tone="ok">Published {list.published_at ? formatDate(list.published_at) : ''}</Badge>
            ) : (
              <Badge tone="warn">Draft · the company cannot see it</Badge>
            )}
            <span className="font-mono text-[12px] text-muted">
              Version {list.version} · built {new Date(list.generated_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
              {list.model ? ` · Report Writer: ${list.model}` : ''}
            </span>
            {list.report_md && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  navigator.clipboard.writeText(list.report_md ?? '').then(
                    () => toast.success('Report copied as Markdown'),
                    () => toast.error('Could not copy'),
                  )
                }
              >
                <Copy aria-hidden="true" /> Copy as Markdown
              </Button>
            )}
          </div>
        )}
        {list?.last_error && !building && <p className="m-0 rounded-btn border-2 border-line bg-bad/40 p-3 text-[14px]">Last build failed: {list.last_error}</p>}
        {published && !closed && (
          <p className="m-0 text-[14px] text-muted">To change scores or the wording, unpublish, adjust overrides on the Screening page, then rebuild. Scores on the report are frozen when it is built.</p>
        )}
      </Card>

      {published && list && <IntroRequests roleId={role.id} ranking={list.ranking} />}
      {hasReport && list && <ShortlistReport roleTitle={role.title} companyName={role.company} challenge={role.challenge} shortlist={list} />}

      <section aria-labelledby="fb-h" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="fb-h" className="m-0 font-display text-[28px] font-extrabold tracking-[-0.02em]">
            Builder feedback
          </h2>
          <span className="font-mono text-[12px] text-muted">
            {feedback.rows.length} of {feedback.screened} screened builders · {closed ? `${released} released` : 'released when the role closes'}
          </span>
        </div>
        <p className="m-0 max-w-[70ch] text-[14px] text-muted">
          Every builder whose code was reviewed gets two strengths and one thing to improve. Never scores, ranks or the decision.
        </p>
        {feedback.rows.length === 0 ? (
          <EmptyState title="No feedback yet" body="It is written right after the report is built." />
        ) : (
          <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-2">
            {feedback.rows.map((r) => (
              <li key={r.submission_id}>
                <Card shadow={3} className="flex h-full flex-col gap-2 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <strong>{r.name}</strong>
                    {r.released_at ? <Badge tone="ok">Released</Badge> : <Badge tone="muted">Draft</Badge>}
                  </div>
                  <ul className="m-0 flex flex-col gap-1 pl-5 text-[14px] leading-[1.5]">
                    {r.strengths.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                  <p className="m-0 text-[14px] leading-[1.5]">
                    <strong>To improve:</strong> {r.improvement}
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent>
          {confirm === 'publish' && (
            <>
              <DialogTitle>Publish to {role.company}?</DialogTitle>
              <DialogDescription>
                The company will see the names, code, interview transcripts and scores of the {list?.ranking.length ?? 0} ranked candidates. Nobody else’s details
                are shared.
              </DialogDescription>
              <DialogFooter>
                <Button variant="secondary" onClick={() => setConfirm(null)}>
                  Cancel
                </Button>
                <Button variant="ember" disabled={busy} onClick={() => act('publish_shortlist', 'Shortlist published')}>
                  Publish
                </Button>
              </DialogFooter>
            </>
          )}
          {confirm === 'unpublish' && (
            <>
              <DialogTitle>Unpublish the shortlist?</DialogTitle>
              <DialogDescription>The company goes back to seeing counts only, until you publish again.</DialogDescription>
              <DialogFooter>
                <Button variant="secondary" onClick={() => setConfirm(null)}>
                  Cancel
                </Button>
                <Button variant="danger" disabled={busy} onClick={() => act('unpublish_shortlist', 'Shortlist unpublished')}>
                  Unpublish
                </Button>
              </DialogFooter>
            </>
          )}
          {confirm === 'close' && (
            <>
              <DialogTitle>Close this role?</DialogTitle>
              <DialogDescription>
                {feedback.rows.length} builders see their feedback. Everyone not on the shortlist is marked as not selected. The shortlist stays published and
                cannot be unpublished after this.
              </DialogDescription>
              <DialogFooter>
                <Button variant="secondary" onClick={() => setConfirm(null)}>
                  Cancel
                </Button>
                <Button variant="primary" disabled={busy} onClick={() => act('close_role', 'Role closed and feedback released')}>
                  Close role
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function Page() {
  return (
    <RequireRole roles={['admin']}>
      <Container className="py-8 sm:py-10">
        <Suspense fallback={<PageSkeleton cards={3} />}>
          <AdminShortlist />
        </Suspense>
      </Container>
    </RequireRole>
  );
}
