'use client';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { motion } from 'motion/react';
import { ArrowLeft, Check, CheckCircle2, Clock, FileText, FolderGit2, Mic, Pencil, Upload } from 'lucide-react';
import { supabase, friendlyDbError, type Tables } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { builderStatus, checkPublicRepo, MAX_RESUME_BYTES, normaliseRepoUrl, openInterview, useBuilder, type CheckResult, type MyFeedback, type OpenInterview } from '@/lib/builder';
import { FeedbackCard } from '@/components/forge/FeedbackCard';
import { LEVELS, LOCATION_TYPES, labelOf } from '@/lib/company';
import { cn, formatDate, uuidParam } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/components/ui/toast';
import { Card, Container, Eyebrow, PageTitle } from '@/components/forge/bits';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/forge/states';
import { Markdown } from '@/components/forge/Markdown';

type Challenge = {
  id: string;
  title: string;
  brief_md: string;
  deliverables_md: string;
  starter_notes_md: string;
  time_limit_hours: number;
  role_title: string;
  level: string | null;
  location_type: string | null;
  stack: string[];
  must_have_skills: string[];
  nice_to_have: string[];
  deadline: string | null;
  company_name: string;
  company_website: string | null;
  company_about: string | null;
  is_open: boolean;
};
type Submission = Pick<Tables<'submissions'>, 'id' | 'repo_url' | 'resume_path' | 'notes' | 'status' | 'created_at'>;

const RULES = [
  'Build in your own public GitHub repo.',
  'AI tools are allowed. Explain your decisions in the README.',
  'Your college, city and name are never used for scoring.',
  'Top builders get a short AI interview about their own code.',
];

function ChallengeInner() {
  const id = uuidParam(useSearchParams().get('id'));
  const { session, profile, loading: authLoading } = useAuth();
  const { state: builder } = useBuilder();
  const [ch, setCh] = useState<{ status: 'loading' | 'error' | 'missing' | 'ready'; data?: Challenge }>({ status: 'loading' });
  const [reg, setReg] = useState<{ loaded: boolean; registeredAt: string | null; submission: Submission | null }>({ loaded: false, registeredAt: null, submission: null });
  const [starting, setStarting] = useState(false);
  const [editing, setEditing] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!id) return setCh({ status: 'missing' });
    setCh({ status: 'loading' });
    const { data, error } = await supabase().rpc('public_challenge', { p_id: id });
    if (error) return setCh({ status: 'error' });
    const row = (data as Challenge[] | null)?.[0];
    setCh(row ? { status: 'ready', data: row } : { status: 'missing' });
  }, [id]);

  const uid = session?.user.id;
  const isBuilder = profile?.role === 'builder';
  const loadMine = useCallback(async () => {
    if (!id || !uid || !isBuilder) return setReg({ loaded: true, registeredAt: null, submission: null });
    const sb = supabase();
    const [r, s] = await Promise.all([
      sb.from('registrations').select('created_at').eq('challenge_id', id).eq('builder_id', uid).maybeSingle(),
      sb.from('submissions').select('id, repo_url, resume_path, notes, status, created_at').eq('challenge_id', id).eq('builder_id', uid).maybeSingle(),
    ]);
    setReg({ loaded: true, registeredAt: r.data?.created_at ?? null, submission: s.data ?? null });
  }, [id, uid, isBuilder]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch when auth is known
    if (!authLoading) loadMine();
  }, [authLoading, loadMine]);

  async function start() {
    if (!id || !uid) return;
    setStarting(true);
    const { error } = await supabase().from('registrations').insert({ challenge_id: id, builder_id: uid });
    setStarting(false);
    if (error && error.code !== '23505') {
      toast.error(error.code === '42501' ? 'This challenge is closed for new builders.' : friendlyDbError(error));
      return;
    }
    await loadMine();
    toast.success('Challenge started. Good luck!');
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  }

  if (ch.status === 'loading') return <PageSkeleton cards={2} />;
  if (ch.status === 'error') return <ErrorState title="Could not load this challenge" onRetry={load} />;
  if (ch.status === 'missing' || !ch.data)
    return (
      <EmptyState
        as="h1"
        title="Challenge not found"
        body="It may have closed, or the link is wrong."
        action={
          <Button asChild variant="secondary">
            <Link href="/challenges">See live challenges</Link>
          </Button>
        }
      />
    );

  const c = ch.data;
  const next = `/challenge?id=${c.id}`;
  const needsProfile = isBuilder && builder.status === 'ready' && !builder.data;
  const sub = reg.submission;
  const windowEnds = reg.registeredAt
    ? new Date(Math.min(new Date(reg.registeredAt).getTime() + c.time_limit_hours * 3600_000, c.deadline ? new Date(`${c.deadline}T23:59:59+05:30`).getTime() : Infinity))
    : null;

  // ── The call to action, shared by the sidebar (desktop) and the sticky bar (phone) ──
  let cta: React.ReactNode = null;
  if (!c.is_open) {
    cta = <p className="m-0 font-bold">Submissions are closed.</p>;
  } else if (authLoading || (isBuilder && (!reg.loaded || builder.status === 'loading'))) {
    cta = <div className="skeleton h-11 w-full" />;
  } else if (!session) {
    cta = (
      <Button asChild size="lg" className="w-full">
        <Link href={`/signin?as=builder&next=${encodeURIComponent(next)}`}>Sign in to start</Link>
      </Button>
    );
  } else if (!isBuilder) {
    cta = <p className="m-0 text-[14px] text-muted">Builder accounts can take part in challenges.</p>;
  } else if (needsProfile) {
    cta = (
      <Button asChild size="lg" className="w-full">
        <Link href={`/builder/onboarding?next=${encodeURIComponent(next)}`}>Set up your builder profile</Link>
      </Button>
    );
  } else if (!reg.registeredAt) {
    cta = (
      <Button size="lg" variant="ember" className="w-full" onClick={start} disabled={starting}>
        {starting ? 'Starting…' : 'Start challenge'}
      </Button>
    );
  } else if (!sub) {
    cta = (
      <Button size="lg" className="w-full" onClick={() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
        <Upload aria-hidden="true" /> Submit your work
      </Button>
    );
  } else {
    const st = builderStatus(sub.status);
    cta = (
      <div className="flex items-center gap-2">
        <CheckCircle2 className="size-5 text-ink" aria-hidden="true" />
        <span className="font-bold">{st.label}</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 pb-24 lg:pb-0">
      <Link href="/challenges" className="inline-flex w-fit items-center gap-1 font-mono text-[13px] font-bold uppercase tracking-[0.04em] no-underline hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> All challenges
      </Link>

      <div className="flex flex-col gap-3">
        <Eyebrow>{c.company_name}</Eyebrow>
        <PageTitle>{c.title}</PageTitle>
        <p className="m-0 text-[16px] text-body">
          {c.role_title} · {labelOf(LEVELS, c.level)} · {labelOf(LOCATION_TYPES, c.location_type)}
        </p>
        <div className="flex flex-wrap gap-2">
          <Badge tone="neutral">
            <Clock className="size-3" aria-hidden="true" /> {c.time_limit_hours}h to build
          </Badge>
          <Badge tone={c.is_open ? 'ember' : 'muted'}>{c.is_open ? (c.deadline ? `Closes ${formatDate(c.deadline)}` : 'Open') : 'Closed'}</Badge>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card shadow={4} className="flex flex-col gap-3 p-5 sm:p-6">
            <Eyebrow>The brief</Eyebrow>
            <Markdown>{c.brief_md}</Markdown>
          </Card>
          <Card shadow={4} className="flex flex-col gap-3 p-5 sm:p-6">
            <Eyebrow>What to submit</Eyebrow>
            <Markdown>{c.deliverables_md}</Markdown>
          </Card>
          {c.starter_notes_md.trim() && (
            <Card shadow={4} className="flex flex-col gap-3 p-5 sm:p-6">
              <Eyebrow>Starter notes</Eyebrow>
              <Markdown>{c.starter_notes_md}</Markdown>
            </Card>
          )}

          {/* Submission area */}
          <div ref={formRef} className="scroll-mt-28">
            {isBuilder && reg.registeredAt && c.is_open && (!sub || editing) && (
              <SubmitForm
                challengeId={c.id}
                uid={uid!}
                existing={sub}
                windowEnds={windowEnds}
                onDone={async () => {
                  setEditing(false);
                  await loadMine();
                }}
                onCancel={sub ? () => setEditing(false) : undefined}
              />
            )}
            {isBuilder && sub && !editing && (
              <SubmissionCard sub={sub} challengeId={c.id} canEdit={c.is_open && sub.status === 'submitted'} onEdit={() => setEditing(true)} />
            )}
          </div>
        </div>

        <aside className="flex min-w-0 flex-col gap-6">
          <Card className="hidden flex-col gap-4 p-5 lg:flex">
            {cta}
            {windowEnds && !sub && <p className="m-0 text-[14px] text-muted">Suggested finish: {windowEnds.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p>}
          </Card>
          <Card shadow={4} className="flex flex-col gap-3 p-5">
            <Eyebrow>Rules</Eyebrow>
            <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[15px] leading-[1.45]">
              {RULES.map((r) => (
                <li key={r} className="flex gap-2">
                  <Check className="mt-[3px] size-4 shrink-0" aria-hidden="true" />
                  {r}
                </li>
              ))}
            </ul>
          </Card>
          {(c.must_have_skills.length > 0 || c.stack.length > 0) && (
            <Card shadow={4} className="flex flex-col gap-3 p-5">
              <Eyebrow>Skills</Eyebrow>
              <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                {[...new Set([...c.must_have_skills, ...c.stack])].map((s) => (
                  <li key={s} className="rounded-chip border-2 border-hairline bg-paper px-2 py-[2px] font-mono text-[12px] font-bold">
                    {s}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {c.company_about && (
            <Card shadow={4} className="flex flex-col gap-2 p-5">
              <Eyebrow>About {c.company_name}</Eyebrow>
              <p className="m-0 text-[15px] leading-[1.5] text-body">{c.company_about}</p>
            </Card>
          )}
        </aside>
      </div>

      {/* Phone: sticky call to action */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-line bg-paper px-4 py-3 lg:hidden">{cta}</div>
    </div>
  );
}

function SubmissionCard({ sub, challengeId, canEdit, onEdit }: { sub: Submission; challengeId: string; canEdit: boolean; onEdit: () => void }) {
  const st = builderStatus(sub.status);
  const [invite, setInvite] = useState<OpenInterview | null>(null);
  const [feedback, setFeedback] = useState<MyFeedback | null>(null);
  useEffect(() => {
    if (!['shortlisted', 'rejected', 'interviewed', 'screened', 'flagged'].includes(sub.status)) return;
    let live = true;
    supabase()
      .rpc('my_feedback')
      .then(({ data }) => live && setFeedback(((data ?? []) as MyFeedback[]).find((f) => f.submission_id === sub.id) ?? null));
    return () => {
      live = false;
    };
  }, [sub.id, sub.status]);
  useEffect(() => {
    if (sub.status !== 'invited') return;
    let live = true;
    supabase()
      .rpc('my_interviews')
      .then(({ data }) => live && setInvite(openInterview(data, challengeId)));
    return () => {
      live = false;
    };
  }, [sub.status, challengeId]);
  return (
    <Card className="flex flex-col gap-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Eyebrow>Your submission</Eyebrow>
        <Badge tone={st.tone}>{st.label}</Badge>
      </div>
      <p className="m-0 text-[16px] leading-[1.5]">{feedback ? 'This role is closed. Thank you for building. Your feedback is below.' : st.body}</p>
      <dl className="m-0 flex flex-col gap-2 text-[15px]">
        <div className="flex min-w-0 items-center gap-2">
          <dt className="sr-only">Repository</dt>
          <FolderGit2 className="size-4 shrink-0" aria-hidden="true" />
          <dd className="m-0 min-w-0 truncate">
            <a href={sub.repo_url} target="_blank" rel="noreferrer" className="underline">
              {sub.repo_url.replace('https://github.com/', '')}
            </a>
          </dd>
        </div>
        {sub.resume_path && (
          <div className="flex items-center gap-2">
            <dt className="sr-only">Resume</dt>
            <FileText className="size-4 shrink-0" aria-hidden="true" />
            <dd className="m-0">Resume uploaded</dd>
          </div>
        )}
        <div className="font-mono text-[12px] text-muted">Submitted {formatDate(sub.created_at)}</div>
      </dl>
      {invite && (
        <Button asChild variant="ember" className="self-start">
          <Link href={`/interview?id=${invite.id}`}>
            <Mic aria-hidden="true" /> {invite.status === 'in_progress' ? 'Continue your interview' : 'Start your interview'}
          </Link>
        </Button>
      )}
      {feedback && <FeedbackCard feedback={feedback} />}
      {canEdit && (
        <Button variant="secondary" size="sm" className="self-start" onClick={onEdit}>
          <Pencil aria-hidden="true" /> Edit submission
        </Button>
      )}
    </Card>
  );
}

function SubmitForm({
  challengeId,
  uid,
  existing,
  windowEnds,
  onDone,
  onCancel,
}: {
  challengeId: string;
  uid: string;
  existing: Submission | null;
  windowEnds: Date | null;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const [repo, setRepo] = useState(existing?.repo_url ?? '');
  const [repoCheck, setRepoCheck] = useState<CheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [consent, setConsent] = useState(!!existing);
  const [shareEmail, setShareEmail] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [phase, setPhase] = useState<'idle' | 'uploading' | 'saving'>('idle');

  async function verifyRepo(value = repo): Promise<CheckResult> {
    const url = normaliseRepoUrl(value);
    if (!url) {
      const r: CheckResult = { ok: false, message: 'Paste a link like https://github.com/you/your-repo' };
      setRepoCheck(r);
      return r;
    }
    setRepo(url);
    setChecking(true);
    const r = await checkPublicRepo(url);
    setChecking(false);
    setRepoCheck(r);
    return r;
  }

  function pickFile(f: File | null) {
    setErrors((e) => ({ ...e, resume: '' }));
    if (!f) return setFile(null);
    if (f.type !== 'application/pdf' && !f.name.toLowerCase().endsWith('.pdf')) {
      setErrors((e) => ({ ...e, resume: 'Upload a PDF file.' }));
      return setFile(null);
    }
    if (f.size > MAX_RESUME_BYTES) {
      setErrors((e) => ({ ...e, resume: 'That file is over 5 MB. Export a smaller PDF.' }));
      return setFile(null);
    }
    setFile(f);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const check = repoCheck && normaliseRepoUrl(repo) === repo ? repoCheck : await verifyRepo();
    if (check.ok === false) errs.repo = check.message;
    if (!file && !existing?.resume_path) errs.resume = 'Upload your resume as a PDF.';
    if (!consent) errs.consent = 'Please confirm to submit.';
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) return;

    const sb = supabase();
    let resumePath = existing?.resume_path ?? null;
    if (file) {
      setPhase('uploading');
      const path = `${uid}/${challengeId}.pdf`;
      const { error } = await sb.storage.from('resumes').upload(path, file, { upsert: true, contentType: 'application/pdf' });
      if (error) {
        setPhase('idle');
        toast.error('The resume upload failed. Please try again.');
        return;
      }
      resumePath = path;
    }
    setPhase('saving');
    const url = normaliseRepoUrl(repo)!;
    const { error } = existing
      ? await sb.from('submissions').update({ repo_url: url, resume_path: resumePath, notes: notes.trim() || null }).eq('id', existing.id)
      : await sb.from('submissions').insert({
          challenge_id: challengeId,
          builder_id: uid,
          repo_url: url,
          resume_path: resumePath,
          notes: notes.trim() || null,
          consent_at: new Date().toISOString(),
          contact_consent: shareEmail,
        });
    setPhase('idle');
    if (error) {
      toast.error(error.code === '42501' ? 'Submissions are closed, or this submission can no longer be changed.' : friendlyDbError(error));
      return;
    }
    toast.success(existing ? 'Submission updated' : 'Submitted! We review every submission after the deadline.');
    onDone();
  }

  const busy = phase !== 'idle';
  return (
    <motion.div initial={{ y: 10 }} animate={{ y: 0 }} transition={{ duration: 0.22 }}>
      <Card className="flex flex-col gap-5 p-5 sm:p-6">
        <div className="flex flex-col gap-1">
          <Eyebrow>{existing ? 'Edit your submission' : 'Submit your work'}</Eyebrow>
          {windowEnds && !existing && (
            <p className="m-0 text-[14px] text-muted">Suggested finish: {windowEnds.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p>
          )}
        </div>
        <form className="flex flex-col gap-5" onSubmit={submit} noValidate>
          <Field
            id="repo"
            label="Public GitHub repo"
            hint="We read your code; we never run it."
            error={errors.repo || (repoCheck && repoCheck.ok === false ? repoCheck.message : null)}
          >
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="repo"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="https://github.com/you/your-repo"
                value={repo}
                onChange={(e) => {
                  setRepo(e.target.value);
                  setRepoCheck(null);
                }}
                onBlur={() => repo.trim() && verifyRepo()}
                aria-invalid={!!errors.repo || repoCheck?.ok === false}
                aria-describedby={errors.repo || repoCheck?.ok === false ? 'repo-error' : 'repo-hint'}
              />
            </div>
            <p className="m-0 min-h-5 text-[14px]" aria-live="polite">
              {checking && <span className="text-muted">Checking the repo…</span>}
              {!checking && repoCheck?.ok === true && (
                <span className="inline-flex items-center gap-1 font-semibold">
                  <Check className="size-4" aria-hidden="true" /> Public repo found
                </span>
              )}
              {!checking && repoCheck?.ok === 'unknown' && <span className="text-muted">{repoCheck.message}</span>}
            </p>
          </Field>

          <Field id="resume" label="Resume (PDF, max 5 MB)" hint="It never adds points to your score. Your name, college and city are removed before any AI reads it." error={errors.resume}>
            <label
              htmlFor="resume"
              className={cn(
                'flex min-h-14 cursor-pointer items-center gap-3 rounded-btn border-2 border-dashed border-line bg-paper px-4 py-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink',
                errors.resume && 'border-ember-ink bg-bad/30',
              )}
            >
              <FileText className="size-5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-[15px]">
                {file ? file.name : existing?.resume_path ? 'Resume uploaded. Choose a file to replace it.' : 'Choose a PDF'}
              </span>
              <span className="shrink-0 font-mono text-[12px] font-bold uppercase">{file || existing?.resume_path ? 'Change' : 'Browse'}</span>
              <input
                id="resume"
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
                aria-invalid={!!errors.resume}
                aria-describedby={errors.resume ? 'resume-error' : 'resume-hint'}
              />
            </label>
          </Field>

          <Field id="notes" label="Notes for the reviewers" optional hint="Anything you want us to know: trade-offs, what you would do next.">
            <Textarea id="notes" rows={4} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>

          {!existing && (
            <div className="flex flex-col gap-2">
              <label className="flex cursor-pointer items-start gap-3 rounded-btn border-2 border-line bg-paper p-4 text-[15px] leading-[1.5]">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-1 size-5 shrink-0 accent-ember"
                  aria-invalid={!!errors.consent}
                  aria-describedby={errors.consent ? 'consent-error' : undefined}
                />
                <span>
                  This is my own work (AI tools allowed, explained in my README). I agree that Forge10 reviews my code and resume with AI to build a shortlist for this company.
                  My name, college, city and gender are never used for scoring.
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-btn border-2 border-line bg-paper p-4 text-[15px] leading-[1.5]">
                <input type="checkbox" checked={shareEmail} onChange={(e) => setShareEmail(e.target.checked)} className="mt-1 size-5 shrink-0 accent-ember" />
                <span>
                  Optional: if I am shortlisted and this company asks for an intro, share my email with them. If you leave this off, Forge10 asks you first.
                </span>
              </label>
              {errors.consent && (
                <p id="consent-error" role="alert" className="m-0 text-[14px] font-semibold text-ember-ink">
                  {errors.consent}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <Button type="submit" size="lg" variant="ember" disabled={busy || checking}>
              {phase === 'uploading' ? 'Uploading resume…' : phase === 'saving' ? 'Saving…' : existing ? 'Save changes' : 'Submit'}
            </Button>
            {onCancel && (
              <Button variant="ghost" onClick={onCancel} disabled={busy}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      </Card>
    </motion.div>
  );
}

export default function ChallengePage() {
  return (
    <Container className="py-6 sm:py-10">
      <Suspense fallback={<PageSkeleton cards={2} />}>
        <ChallengeInner />
      </Suspense>
    </Container>
  );
}
