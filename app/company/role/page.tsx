'use client';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { motion } from 'motion/react';
import { ArrowLeft, Check, Pencil, Plus, RefreshCw, Rocket, Sparkles, Trash2 } from 'lucide-react';
import { supabase, callFunction, friendlyDbError, type Tables } from '@/lib/supabase';
import { LEVELS, LOCATION_TYPES, labelOf } from '@/lib/company';
import { cn, formatDate, uuidParam } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { RequireRole } from '@/components/forge/RequireRole';
import { Card, Container, Eyebrow, PageTitle } from '@/components/forge/bits';
import { EmptyState, ErrorState, Forging, PageSkeleton } from '@/components/forge/states';
import { Markdown } from '@/components/forge/Markdown';
import { RoleStatusChip, roleStatusLabel } from '@/components/forge/StatusChip';
import { ROLE_STEPS, roleStage } from '@/lib/roleStage';
import { dbRoom } from '@/components/shortlist/decisions';
import { challengePreview } from '@/supabase/functions/_shared/preview';
import { ForgeFloor } from '@/components/forge/ForgeFloor';
import { ForgeText } from '@/components/forge/ForgeText';
import { ShortlistReport, type ShortlistData } from '@/components/forge/ShortlistReport';

type Role = Tables<'roles'>;
type Challenge = Tables<'challenges'>;
type RubricItem = { criterion: string; what_good_looks_like: string };
type Rubric = { code_quality: RubricItem[]; problem_solving: RubricItem[]; tests_docs: RubricItem[] };
const RUBRIC_KEYS: { key: keyof Rubric; label: string }[] = [
  { key: 'code_quality', label: 'Code quality' },
  { key: 'problem_solving', label: 'Problem solving' },
  { key: 'tests_docs', label: 'Tests & docs' },
];
const TIME_LIMITS = [24, 36, 48, 72];
const TABS = ['challenge', 'pipeline', 'shortlist'];
const initialTab = (t: string | null) => (t && TABS.includes(t) ? t : 'challenge');

function asRubric(v: unknown): Rubric {
  const r = (v ?? {}) as Partial<Rubric>;
  const list = (x: unknown) => (Array.isArray(x) ? (x as RubricItem[]).map((i) => ({ criterion: i?.criterion ?? '', what_good_looks_like: i?.what_good_looks_like ?? '' })) : []);
  return { code_quality: list(r.code_quality), problem_solving: list(r.problem_solving), tests_docs: list(r.tests_docs) };
}

const plusDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

// Challenge generation runs in the background; the role row carries its state (generation_status).
const POLL_MS = 1_200;
/** Offer "Retry" once a run has gone on this long (most finish in 10–60 s). */
const SLOW_MS = 90_000;
/** The server gives a run at most ~130 s; past this it was cut off without recording why. */
const STALE_MS = 170_000;

// ─────────────────────────────────────────────────────────────────────────
function RolePage() {
  const params = useSearchParams();
  const router = useRouter();
  const id = uuidParam(params.get('id'));
  const autoGenerate = params.get('generate') === '1';

  const [role, setRole] = useState<Role | null>(null);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [status, setStatus] = useState<'loading' | 'error' | 'missing' | 'ready'>('loading');
  const [starting, setStarting] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [genSince, setGenSince] = useState<number | null>(null);
  // A finished draft waits here while its last words are still being forged on screen.
  const [finale, setFinale] = useState<{ role: Role; challenge: Challenge } | null>(null);
  const autoRan = useRef(false);
  const lastInstruction = useRef<string | undefined>(undefined);

  const load = useCallback(async () => {
    if (!id) {
      setStatus('missing');
      return;
    }
    setStatus('loading');
    const sb = supabase();
    const [r, c] = await Promise.all([
      sb.from('roles').select('*').eq('id', id).maybeSingle(),
      sb.from('challenges').select('*').eq('role_id', id).maybeSingle(),
    ]);
    if (r.error || c.error) {
      setStatus('error');
      return;
    }
    if (!r.data) {
      setStatus('missing');
      return;
    }
    setRole(r.data);
    setChallenge(c.data);
    setStatus('ready');
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);

  // Start a run (or, with retry, replace one that is slow or stuck). The page then follows the role row.
  const generate = useCallback(
    async (instruction?: string, retry = false) => {
      if (!id) return;
      lastInstruction.current = instruction;
      setStarting(true);
      setGenError(null);
      try {
        await callFunction<{ status: string }>('generate-challenge', { role_id: id, ...(instruction ? { instruction } : {}), ...(retry ? { retry: true } : {}) });
        setGenSince(Date.now());
        setRole((r) => (r ? { ...r, generation_status: 'generating', generation_error: null } : r));
      } catch (e) {
        setGenError((e as Error).message);
      } finally {
        setStarting(false);
      }
    },
    [id],
  );

  // Follow a running generation until the server marks it done (status cleared) or failed.
  const genStatus = role?.generation_status ?? null;
  useEffect(() => {
    if (!id || genStatus !== 'generating') return;
    let alive = true;
    const tick = async () => {
      const sb = supabase();
      const { data: r } = await sb.from('roles').select('*').eq('id', id).maybeSingle();
      if (!alive || !r) return;
      if (r.generation_status === 'generating') return setRole(r);
      if (r.generation_status === null) {
        const { data: c } = await sb.from('challenges').select('*').eq('role_id', id).maybeSingle();
        if (!alive) return;
        if (c) {
          clearInterval(t);
          setFinale({ role: r, challenge: c });
          return;
        }
        toast.success(lastInstruction.current ? 'New draft ready' : 'Your challenge draft is ready');
      }
      setGenSince(null);
      setRole(r);
    };
    const t = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [id, genStatus]);

  const openDraft = useCallback(() => {
    if (!finale) return;
    setChallenge(finale.challenge);
    setRole(finale.role);
    setGenSince(null);
    setFinale(null);
    toast.success(lastInstruction.current ? 'New draft ready' : 'Your challenge draft is ready');
  }, [finale]);

  // Arriving from the intake form: generate once, then drop ?generate=1 from the URL.
  useEffect(() => {
    if (status !== 'ready' || !autoGenerate || autoRan.current) return;
    autoRan.current = true;
    router.replace(`/company/role?id=${id}`, { scroll: false });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot kickoff triggered by the URL
    if (!challenge && role?.generation_status !== 'generating') generate();
  }, [status, autoGenerate, challenge, role?.generation_status, generate, router, id]);

  if (status === 'loading') return <PageSkeleton cards={2} />;
  if (status === 'error') return <ErrorState title="Could not load this role" onRetry={load} />;
  if (status === 'missing' || !role)
    return (
      <EmptyState
        as="h1"
        title="Role not found"
        body="It may have been deleted, or it belongs to another account."
        action={
          <Button asChild variant="secondary">
            <Link href="/company">Back to your roles</Link>
          </Button>
        }
      />
    );

  const editable = role.status === 'draft' || role.status === 'challenge_ready';
  // A run found on load (another tab, a refresh) is timed from the server's start.
  const since = genSince ?? (role.generation_started_at ? Date.parse(role.generation_started_at) : null);
  const running = role.generation_status === 'generating';
  const failure =
    genError ??
    (role.generation_status === 'failed' ? (role.generation_error ?? 'The challenge could not be generated. Please try again.') : null);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/company" className="inline-flex w-fit items-center gap-1 font-mono text-[13px] font-bold uppercase tracking-[0.04em] no-underline hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> All roles
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <RoleStatusChip status={role.status} />
            <span className="font-mono text-[12px] text-muted">
              {labelOf(LEVELS, role.level)} · {labelOf(LOCATION_TYPES, role.location_type)}
              {role.deadline ? ` · closes ${formatDate(role.deadline)}` : ''}
            </span>
          </div>
          <PageTitle className="break-words">{role.title}</PageTitle>
        </div>
        {editable && (
          <Button asChild variant="secondary" size="sm">
            <Link href={`/company/new-role?id=${role.id}`}>
              <Pencil aria-hidden="true" /> Edit role details
            </Link>
          </Button>
        )}
      </div>

      <Tabs defaultValue={initialTab(params.get('tab'))}>
        <TabsList>
          <TabsTrigger value="challenge">Challenge</TabsTrigger>
          <TabsTrigger value="pipeline">Pipeline</TabsTrigger>
          <TabsTrigger value="shortlist">Shortlist</TabsTrigger>
        </TabsList>
        <TabsContent value="challenge">
          <ChallengeTab
            role={role}
            challenge={challenge}
            starting={starting}
            finale={finale?.challenge ?? null}
            onOpenDraft={openDraft}
            running={running}
            since={since}
            genError={failure}
            onGenerate={generate}
            onRetry={() => generate(lastInstruction.current, true)}
            onSaved={setChallenge}
            onApproved={(c, deadline) => {
              setChallenge(c);
              setRole({ ...role, status: 'live', deadline: deadline ?? role.deadline });
            }}
          />
        </TabsContent>
        <TabsContent value="pipeline">
          <PipelineTab role={role} />
        </TabsContent>
        <TabsContent value="shortlist">
          <ShortlistTab role={role} challenge={challenge} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ── Challenge tab ────────────────────────────────────────────────────────
function ChallengeTab({
  role,
  challenge,
  starting,
  finale,
  onOpenDraft,
  running,
  since,
  genError,
  onGenerate,
  onRetry,
  onSaved,
  onApproved,
}: {
  role: Role;
  challenge: Challenge | null;
  starting: boolean;
  finale: Challenge | null;
  onOpenDraft: () => void;
  running: boolean;
  since: number | null;
  genError: string | null;
  onGenerate: (instruction?: string) => void;
  onRetry: () => void;
  onSaved: (c: Challenge) => void;
  onApproved: (c: Challenge, deadline: string | null) => void;
}) {
  const elapsed = useElapsed(running ? since : null);
  const stale = running && elapsed >= STALE_MS;
  const error = stale ? 'Generating stopped before it finished. Please try again.' : genError;
  if (finale) return <GeneratingCard preview={previewOf(finale)} elapsed={elapsed} retrying={false} onRetry={onRetry} onDone={onOpenDraft} />;
  if (starting || (running && !stale)) return <GeneratingCard preview={running ? role.generation_preview : null} elapsed={running ? elapsed : 0} retrying={starting} onRetry={onRetry} />;

  if (!challenge) {
    return (
      <div className="flex flex-col gap-4">
        {error && <ErrorState title="The challenge could not be generated" body={error} onRetry={onRetry} />}
        {!error && (
          <EmptyState
            title="No challenge yet"
            body="Forge10 turns your role and real problem into a small, realistic challenge a strong junior can finish in a couple of days. You can edit every word before it goes live."
            action={
              <Button variant="ember" onClick={() => onGenerate()}>
                <Sparkles aria-hidden="true" /> Generate challenge
              </Button>
            }
          />
        )}
      </div>
    );
  }

  if (challenge.status === 'approved') return <ApprovedChallenge challenge={challenge} role={role} />;

  return <DraftEditor key={challenge.id + challenge.ai_version + challenge.created_at} challenge={challenge} role={role} genError={error} onGenerate={onGenerate} onRetry={onRetry} onSaved={onSaved} onApproved={onApproved} />;
}

/** Milliseconds since `since`, ticking every second; 0 when not running. */
function useElapsed(since: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  return since === null ? 0 : Math.max(0, now - since);
}

const previewOf = (c: Challenge) => challengePreview(JSON.stringify(c));

/** `onDone` set = the draft is finished; only the last words are still being shown. */
function GeneratingCard({ preview, elapsed, retrying, onRetry, onDone }: { preview: string | null; elapsed: number; retrying: boolean; onRetry: () => void; onDone?: () => void }) {
  const slow = !onDone && elapsed >= SLOW_MS;
  return (
    <Card className="flex flex-col gap-5 p-6 sm:p-8" aria-busy="true">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Forging label="Forging your challenge" />
        {onDone ? (
          <Button variant="ember" size="sm" onClick={onDone}>
            Open the draft
          </Button>
        ) : (
          <span className="font-mono text-[13px] text-muted" aria-live="off">
            {elapsed > 0 ? `${Math.round(elapsed / 1000)} s · ` : ''}usually 20–60 seconds
          </span>
        )}
      </div>
      {slow && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-card border-2 border-line bg-warn px-4 py-3">
          <p className="m-0 text-[15px] leading-[1.5]">This is taking longer than usual. The AI retries on its own, or you can start again.</p>
          <Button variant="secondary" size="sm" onClick={onRetry} disabled={retrying}>
            <RefreshCw aria-hidden="true" /> {retrying ? 'Restarting…' : 'Retry'}
          </Button>
        </div>
      )}
      {preview ? (
        <ForgeText text={preview} everyMs={POLL_MS} onDone={onDone} />
      ) : (
        <div className="flex min-h-40 items-center gap-4 text-[17px] text-body">
          <span className="forge-cursor" aria-hidden="true" /> Heating the metal. Your challenge appears here word by word.
        </div>
      )}
    </Card>
  );
}

type Form = {
  title: string;
  brief_md: string;
  deliverables_md: string;
  starter_notes_md: string;
  time_limit_hours: number;
  rubric: Rubric;
  interview_focus: string[];
};

function toForm(c: Challenge): Form {
  return {
    title: c.title,
    brief_md: c.brief_md,
    deliverables_md: c.deliverables_md,
    starter_notes_md: c.starter_notes_md,
    time_limit_hours: c.time_limit_hours,
    rubric: asRubric(c.rubric),
    interview_focus: c.interview_focus ?? [],
  };
}

function DraftEditor({
  challenge,
  role,
  genError,
  onGenerate,
  onRetry,
  onSaved,
  onApproved,
}: {
  challenge: Challenge;
  role: Role;
  genError: string | null;
  onGenerate: (instruction?: string) => void;
  onRetry: () => void;
  onSaved: (c: Challenge) => void;
  onApproved: (c: Challenge, deadline: string | null) => void;
}) {
  const initial = useMemo(() => toForm(challenge), [challenge]);
  const [f, setF] = useState<Form>(initial);
  const [saving, setSaving] = useState(false);
  const [regenOpen, setRegenOpen] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const dirty = JSON.stringify(f) !== JSON.stringify(initial);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));

  const problems = useMemo(() => {
    const p: string[] = [];
    if (!f.title.trim()) p.push('Title is empty.');
    if (!f.brief_md.trim()) p.push('Brief is empty.');
    if (!f.deliverables_md.trim()) p.push('Deliverables are empty.');
    return p;
  }, [f]);

  async function save(): Promise<Challenge | null> {
    if (problems.length) {
      toast.error(problems[0]);
      return null;
    }
    setSaving(true);
    const clean = {
      ...f,
      title: f.title.trim(),
      interview_focus: f.interview_focus.map((s) => s.trim()).filter(Boolean),
      rubric: Object.fromEntries(
        RUBRIC_KEYS.map(({ key }) => [key, f.rubric[key].filter((i) => i.criterion.trim() || i.what_good_looks_like.trim())]),
      ),
    };
    const { data, error } = await supabase().from('challenges').update(clean).eq('id', challenge.id).select().single();
    setSaving(false);
    if (error) {
      toast.error(friendlyDbError(error));
      return null;
    }
    onSaved(data);
    toast.success('Changes saved');
    return data;
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Action bar */}
      <div className="z-30 -mx-1 flex md:sticky md:top-[104px] flex-wrap items-center justify-between gap-3 rounded-card border-2 border-line bg-paper px-4 py-3 shadow-hard-3">
        <div className="flex items-center gap-2">
          <Badge tone="warn">Draft</Badge>
          <span className="text-[14px] text-muted">{dirty ? 'Unsaved changes' : 'All changes saved'}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setRegenOpen(true)}>
            <RefreshCw aria-hidden="true" /> Regenerate
          </Button>
          <Button variant="secondary" size="sm" onClick={save} disabled={!dirty || saving}>
            <Check aria-hidden="true" /> {saving ? 'Saving…' : 'Save'}
          </Button>
          <Button variant="ember" size="sm" onClick={() => setApproveOpen(true)}>
            <Rocket aria-hidden="true" /> Approve & go live
          </Button>
        </div>
      </div>

      {genError && <ErrorState title="Regeneration failed" body={`${genError} Your current draft is unchanged.`} onRetry={onRetry} />}

      <motion.div initial={{ y: 8 }} animate={{ y: 0 }} transition={{ duration: 0.22 }} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card className="flex flex-col gap-5 p-5 sm:p-6">
            <Field id="c-title" label="Challenge title">
              <Textarea id="c-title" rows={1} value={f.title} onChange={(e) => set('title', e.target.value.replace(/\n/g, ' '))} maxLength={120} className="min-h-11 resize-none font-display text-[20px] font-extrabold leading-tight [field-sizing:content]" />
            </Field>
            <Field id="c-time" label="Time limit" hint="How long builders get once they start. 48 hours suits most juniors.">
              <Select value={String(f.time_limit_hours)} onValueChange={(v) => set('time_limit_hours', Number(v))}>
                <SelectTrigger id="c-time" className="sm:max-w-[200px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[...new Set([...TIME_LIMITS, f.time_limit_hours])].sort((a, b) => a - b).map((h) => (
                    <SelectItem key={h} value={String(h)}>
                      {h} hours
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </Card>

          <MarkdownSection id="c-brief" label="Brief" value={f.brief_md} onChange={(v) => set('brief_md', v)} rows={12} />
          <MarkdownSection id="c-deliverables" label="Deliverables" value={f.deliverables_md} onChange={(v) => set('deliverables_md', v)} rows={7} />
          <MarkdownSection id="c-starter" label="Starter notes" value={f.starter_notes_md} onChange={(v) => set('starter_notes_md', v)} rows={7} />
        </div>

        <aside className="flex min-w-0 flex-col gap-6">
          <Card shadow={4} className="flex flex-col gap-4 p-5">
            <div>
              <Eyebrow>Scoring rubric</Eyebrow>
              <p className="m-0 mt-1 text-[14px] text-muted">How the AI screener judges each repo.</p>
            </div>
            {RUBRIC_KEYS.map(({ key, label }) => (
              <RubricEditor key={key} label={label} items={f.rubric[key]} onChange={(items) => set('rubric', { ...f.rubric, [key]: items })} />
            ))}
          </Card>
          <Card shadow={4} className="flex flex-col gap-3 p-5">
            <div>
              <Eyebrow>Interview focus</Eyebrow>
              <p className="m-0 mt-1 text-[14px] text-muted">Topics the AI interviewer asks each builder about their own code.</p>
            </div>
            <ListEditor items={f.interview_focus} onChange={(v) => set('interview_focus', v)} addLabel="Add a topic" itemLabel="Interview topic" />
          </Card>
          <p className="m-0 font-mono text-[11px] text-muted">Generated by {challenge.ai_version ?? 'AI'}</p>
        </aside>
      </motion.div>

      <RegenerateDialog
        open={regenOpen}
        onOpenChange={setRegenOpen}
        dirty={dirty}
        onConfirm={(instruction) => {
          setRegenOpen(false);
          onGenerate(instruction);
        }}
      />
      <ApproveDialog
        open={approveOpen}
        onOpenChange={setApproveOpen}
        role={role}
        problems={problems}
        dirty={dirty}
        onApprove={async (deadline) => {
          // Save pending edits first so what goes live is what the company sees.
          if (dirty) {
            const saved = await save();
            if (!saved) return false;
          }
          const { data, error } = await supabase().rpc('approve_challenge', { p_challenge_id: challenge.id, p_deadline: deadline || undefined });
          if (error) {
            toast.error(friendlyDbError(error));
            return false;
          }
          onApproved(data as Challenge, deadline || null);
          toast.success('Your challenge is live');
          return true;
        }}
      />
    </div>
  );
}

function MarkdownSection({ id, label, value, onChange, rows }: { id: string; label: string; value: string; onChange: (v: string) => void; rows: number }) {
  const [editing, setEditing] = useState(false);
  return (
    <Card shadow={4} className="flex flex-col gap-3 p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        {editing ? (
          <label htmlFor={id} className="font-mono text-[13px] font-bold uppercase tracking-[0.06em] text-ember-ink">
            {label}
          </label>
        ) : (
          <Eyebrow>{label}</Eyebrow>
        )}
        <Button variant="ghost" size="sm" onClick={() => setEditing((e) => !e)} aria-expanded={editing} aria-controls={id}>
          {editing ? (<><Check aria-hidden="true" /> Done</>) : (<><Pencil aria-hidden="true" /> Edit<span className="sr-only"> {label}</span></>)}
        </Button>
      </div>
      {editing ? (
        <>
          <Textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} rows={rows} className="font-mono text-[14px]" autoFocus />
          <p className="m-0 text-[13px] text-muted">Markdown: **bold**, - bullet lists, ## headings.</p>
        </>
      ) : value.trim() ? (
        <div id={id}>
          <Markdown>{value}</Markdown>
        </div>
      ) : (
        <p id={id} className="m-0 text-[15px] italic text-muted">
          Empty. Click Edit to write this section.
        </p>
      )}
    </Card>
  );
}

function RubricEditor({ label, items, onChange }: { label: string; items: RubricItem[]; onChange: (v: RubricItem[]) => void }) {
  const update = (i: number, patch: Partial<RubricItem>) => onChange(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  return (
    <fieldset className="m-0 flex flex-col gap-3 border-0 border-t-2 border-hairline p-0 pt-3">
      <legend className="float-left mb-1 w-full text-[15px] font-bold">{label}</legend>
      {items.map((it, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-btn border-2 border-hairline bg-paper p-3">
          <div className="flex items-start gap-2">
            <Textarea rows={1} aria-label={`${label} criterion ${i + 1}`} value={it.criterion} onChange={(e) => update(i, { criterion: e.target.value.replace(/\n/g, ' ') })} className="min-h-9 resize-none py-[6px] text-[14px] font-semibold [field-sizing:content]" maxLength={120} />
            <Button variant="ghost" size="icon" className="size-9 shrink-0" aria-label={`Remove ${label} criterion ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
          <Textarea aria-label={`${label} criterion ${i + 1}: what good looks like`} value={it.what_good_looks_like} onChange={(e) => update(i, { what_good_looks_like: e.target.value })} rows={2} className="min-h-16 resize-none text-[14px] [field-sizing:content]" maxLength={400} />
        </div>
      ))}
      {items.length < 6 && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => onChange([...items, { criterion: '', what_good_looks_like: '' }])}>
          <Plus aria-hidden="true" /> Add criterion
        </Button>
      )}
    </fieldset>
  );
}

function ListEditor({ items, onChange, addLabel, itemLabel }: { items: string[]; onChange: (v: string[]) => void; addLabel: string; itemLabel: string }) {
  return (
    <div className="flex flex-col gap-2">
      {items.map((it, i) => (
        <div key={i} className="flex items-start gap-2">
          <Textarea rows={1} aria-label={`${itemLabel} ${i + 1}`} value={it} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value.replace(/\n/g, ' ') : x)))} className="min-h-9 resize-none py-[6px] text-[14px] [field-sizing:content]" maxLength={200} />
          <Button variant="ghost" size="icon" className="size-9 shrink-0" aria-label={`Remove ${itemLabel} ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      ))}
      {items.length < 6 && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => onChange([...items, ''])}>
          <Plus aria-hidden="true" /> {addLabel}
        </Button>
      )}
    </div>
  );
}

const QUICK_INSTRUCTIONS = ['Make it easier', 'Make it harder', 'More frontend', 'More backend', 'Shorter brief'];

function RegenerateDialog({ open, onOpenChange, dirty, onConfirm }: { open: boolean; onOpenChange: (o: boolean) => void; dirty: boolean; onConfirm: (instruction?: string) => void }) {
  const [instruction, setInstruction] = useState('');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Regenerate the challenge</DialogTitle>
        <DialogDescription>
          Tell the AI what to change. The new draft replaces the current one{dirty ? ', including your unsaved edits' : ''}.
        </DialogDescription>
        <div className="flex flex-wrap gap-2">
          {QUICK_INSTRUCTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => setInstruction(q)}
              className={cn('nb rounded-chip border-2 border-line bg-paper px-3 py-1 text-[14px] font-semibold [--sh:2px]', instruction === q && 'bg-ember text-coal')}
            >
              {q}
            </button>
          ))}
        </div>
        <Field id="regen-instruction" label="Instruction" optional>
          <Textarea id="regen-instruction" rows={3} maxLength={300} value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="e.g. Focus on the API, drop the UI requirement" />
        </Field>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="ember" onClick={() => onConfirm(instruction.trim() || undefined)}>
            <Sparkles aria-hidden="true" /> Regenerate
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ApproveDialog({
  open,
  onOpenChange,
  role,
  problems,
  dirty,
  onApprove,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  role: Role;
  problems: string[];
  dirty: boolean;
  onApprove: (deadline: string) => Promise<boolean>;
}) {
  const [deadline, setDeadline] = useState(role.deadline ?? plusDays(14));
  const [busy, setBusy] = useState(false);
  const minDate = plusDays(1);
  const invalidDate = !deadline || deadline < minDate;
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent>
        <DialogTitle>Approve and go live?</DialogTitle>
        <DialogDescription>
          Builders across India will be able to see and solve this challenge. After it goes live, the brief is locked so everyone solves the same problem.
        </DialogDescription>
        {problems.length > 0 ? (
          <ul role="alert" className="m-0 list-disc pl-5 font-semibold text-ember-ink">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : (
          <Field id="approve-deadline" label="Submission deadline" error={invalidDate ? 'Pick a date from tomorrow onwards.' : null}>
            <Input id="approve-deadline" type="date" min={minDate} value={deadline} onChange={(e) => setDeadline(e.target.value)} className="sm:max-w-[240px]" aria-invalid={invalidDate} />
          </Field>
        )}
        {dirty && problems.length === 0 && <p className="m-0 text-[14px] text-muted">Your unsaved edits will be saved first.</p>}
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
            Not yet
          </Button>
          <Button
            variant="ember"
            disabled={busy || problems.length > 0 || invalidDate}
            onClick={async () => {
              setBusy(true);
              const ok = await onApprove(deadline);
              setBusy(false);
              if (ok) onOpenChange(false);
            }}
          >
            <Rocket aria-hidden="true" /> {busy ? 'Going live…' : 'Approve & go live'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ApprovedChallenge({ challenge, role }: { challenge: Challenge; role: Role }) {
  const rubric = asRubric(challenge.rubric);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-6">
        <Card className="flex flex-col gap-3 p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="ember">Live</Badge>
            <span className="font-mono text-[12px] text-muted">
              {challenge.time_limit_hours}h time limit · approved {formatDate(challenge.approved_at)}
              {role.deadline ? ` · closes ${formatDate(role.deadline)}` : ''}
            </span>
          </div>
          <h2 className="m-0 font-display text-[28px] font-extrabold leading-tight tracking-[-0.02em]">{challenge.title}</h2>
          <p className="m-0 text-[14px] text-muted">The brief is locked now that builders can see it. Contact Forge10 if something must change.</p>
        </Card>
        {[
          ['Brief', challenge.brief_md],
          ['Deliverables', challenge.deliverables_md],
          ['Starter notes', challenge.starter_notes_md],
        ].map(([label, md]) => (
          <Card key={label} shadow={4} className="flex flex-col gap-3 p-5 sm:p-6">
            <Eyebrow>{label}</Eyebrow>
            <Markdown>{md}</Markdown>
          </Card>
        ))}
      </div>
      <aside className="flex min-w-0 flex-col gap-6">
        <Card shadow={4} className="flex flex-col gap-4 p-5">
          <Eyebrow>Scoring rubric</Eyebrow>
          {RUBRIC_KEYS.map(({ key, label }) => (
            <div key={key} className="flex flex-col gap-2 border-t-2 border-hairline pt-3">
              <p className="m-0 text-[15px] font-bold">{label}</p>
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {rubric[key].map((it, i) => (
                  <li key={i} className="text-[14px] leading-[1.45]">
                    <strong>{it.criterion}.</strong> <span className="text-body">{it.what_good_looks_like}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Card>
        <Card shadow={4} className="flex flex-col gap-3 p-5">
          <Eyebrow>Interview focus</Eyebrow>
          <ul className="m-0 list-disc pl-5 text-[14px] leading-[1.5]">
            {(challenge.interview_focus ?? []).map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </Card>
      </aside>
    </div>
  );
}

// ── Shortlist tab ────────────────────────────────────────────────────────
function ShortlistTab({ role, challenge }: { role: Role; challenge: Challenge | null }) {
  const [state, setState] = useState<{ status: 'loading' | 'error' | 'ready'; list?: ShortlistData | null; company?: string }>({ status: 'loading' });
  const room = useMemo(() => dbRoom(role.id), [role.id]);
  const load = useCallback(async () => {
    setState({ status: 'loading' });
    const sb = supabase();
    // RLS returns the row only once Forge10 has published it.
    const [list, company] = await Promise.all([
      sb.from('shortlists').select('funnel, ranking, generated_at, published, published_at').eq('role_id', role.id).maybeSingle(),
      sb.from('companies').select('name').eq('id', role.company_id).maybeSingle(),
    ]);
    if (list.error || company.error) return setState({ status: 'error' });
    setState({ status: 'ready', list: list.data as unknown as ShortlistData | null, company: company.data?.name ?? '' });
  }, [role.id, role.company_id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);

  if (state.status === 'loading') return <PageSkeleton cards={3} />;
  if (state.status === 'error') return <ErrorState title="Could not load the shortlist" onRetry={load} />;
  if (!state.list?.published || !state.list.ranking.length)
    return (
      <EmptyState
        title="Your shortlist appears here"
        body="Once builders have submitted, been screened and interviewed, Forge10 publishes a ranked top 10 with code, interview transcripts and a score breakdown for each person."
      />
    );
  return <ShortlistReport roleTitle={role.title} companyName={state.company ?? ''} challenge={challenge} shortlist={state.list} room={room} />;
}

// ── Pipeline tab ─────────────────────────────────────────────────────────
type Funnel = { registered: number; submitted: number; screened: number; invited: number; interviewed: number; shortlisted: number; flagged: number };

function PipelineTab({ role }: { role: Role }) {
  const [funnel, setFunnel] = useState<{ status: 'loading' | 'error' | 'ready'; data?: Funnel }>({ status: 'loading' });
  const load = useCallback(async () => {
    setFunnel({ status: 'loading' });
    const { data, error } = await supabase().rpc('role_funnel', { p_role_id: role.id });
    setFunnel(error ? { status: 'error' } : { status: 'ready', data: data as Funnel });
  }, [role.id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);

  const currentIdx = ROLE_STEPS.indexOf(roleStage(role.status, funnel.data));

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="funnel-h" className="flex flex-col gap-4">
        <h2 id="funnel-h" className="m-0 font-mono text-[13px] font-bold uppercase tracking-[0.06em] text-ember-ink">
          Funnel
        </h2>
        {funnel.status === 'error' ? (
          <ErrorState title="Could not load the funnel" onRetry={load} />
        ) : (
          <div className="flex flex-col gap-6 rounded-card border-2 border-line bg-card p-5 sm:p-7">
            {funnel.status === 'loading' ? <Skeleton className="h-28 w-full" /> : <ForgeFloor funnel={funnel.data ?? {}} />}
            <p className="m-0 border-t-2 border-hairline pt-4 text-[15px] text-body">
              {funnel.data?.invited ?? 0} invited to the AI interview. {funnel.data?.flagged ?? 0} could not explain their own code.
            </p>
          </div>
        )}
        <p className="m-0 text-[14px] text-muted">You see counts only until your shortlist is published. Then the Shortlist tab shows the ranked candidates, their code and interview transcripts.</p>
      </section>

      <section aria-labelledby="timeline-h" className="flex flex-col gap-4">
        <h2 id="timeline-h" className="m-0 font-mono text-[13px] font-bold uppercase tracking-[0.06em] text-ember-ink">
          Status
        </h2>
        <ol className="m-0 flex list-none flex-col gap-0 p-0">
          {ROLE_STEPS.map((s, i) => {
            const done = currentIdx >= 0 && i < currentIdx;
            const now = i === currentIdx;
            return (
              <li key={s} className="flex items-stretch gap-3" aria-current={now ? 'step' : undefined}>
                <div className="flex flex-col items-center">
                  <span className={cn('mt-1 size-4 shrink-0 rounded-chip border-2 border-line', done ? 'bg-ink' : now ? 'bg-ember' : 'bg-card')} />
                  {i < ROLE_STEPS.length - 1 && <span className={cn('w-[2px] flex-1', done ? 'bg-ink' : 'bg-hairline')} />}
                </div>
                <p className={cn('m-0 pb-5 text-[15px]', now ? 'font-bold' : done ? 'text-ink' : 'text-muted')}>
                  {roleStatusLabel(s)}
                  {now && <span className="sr-only"> (current)</span>}
                </p>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <RequireRole roles={['company', 'admin']}>
      <Container className="py-8 sm:py-10">
        <Suspense fallback={<PageSkeleton cards={2} />}>
          <RolePage />
        </Suspense>
      </Container>
    </RequireRole>
  );
}
