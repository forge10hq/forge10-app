'use client';
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check, Sparkles } from 'lucide-react';
import { supabase, friendlyDbError } from '@/lib/supabase';
import { useMyCompany, LEVELS, LOCATION_TYPES, labelOf } from '@/lib/company';
import { cn, formatDate, uuidParam } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RequireRole } from '@/components/forge/RequireRole';
import { Card, Container, Eyebrow, PageTitle } from '@/components/forge/bits';
import { ErrorState, PageSkeleton } from '@/components/forge/states';
import { TagInput } from '@/components/forge/TagInput';

type Draft = {
  title: string;
  level: string;
  location_type: string;
  deadline: string;
  problem_statement: string;
  first_month_work: string;
  stack: string[];
  must_have_skills: string[];
  nice_to_have: string[];
};
const EMPTY: Draft = {
  title: '', level: '', location_type: '', deadline: '', problem_statement: '', first_month_work: '',
  stack: [], must_have_skills: [], nice_to_have: [],
};

const STEPS = [
  { key: 'basics', label: 'Role basics', question: 'Who are you hiring?' },
  { key: 'problem', label: 'The real problem', question: 'What real problem would they help solve?' },
  { key: 'month', label: 'First month', question: 'What does their first month look like?' },
  { key: 'stack', label: 'Stack & skills', question: 'What will they build with?' },
  { key: 'review', label: 'Review', question: 'Does this look right?' },
] as const;

const today = () => new Date().toISOString().slice(0, 10);

function validate(step: number, d: Draft): Record<string, string> {
  const e: Record<string, string> = {};
  if (step === 0) {
    if (!d.title.trim()) e.title = 'Give the role a title.';
    if (!d.level) e.level = 'Pick a level.';
    if (!d.location_type) e.location_type = 'Pick where they will work.';
    if (d.deadline && d.deadline < today()) e.deadline = 'The deadline must be in the future.';
  }
  if (step === 1 && d.problem_statement.trim().length < 40)
    e.problem_statement = 'Add a little more detail (at least a couple of sentences). This is what the challenge is built from.';
  if (step === 2 && d.first_month_work.trim().length < 20) e.first_month_work = 'Describe their first month in a sentence or two.';
  if (step === 3) {
    if (!d.stack.length) e.stack = 'Add at least one technology.';
    if (!d.must_have_skills.length) e.must_have_skills = 'Add at least one must-have skill.';
  }
  return e;
}

function NewRole() {
  const router = useRouter();
  const params = useSearchParams();
  const { state: company, reload } = useMyCompany();
  const [roleId, setRoleId] = useState<string | null>(uuidParam(params.get('id')));
  const [loadingRole, setLoadingRole] = useState(!!uuidParam(params.get('id')));
  const [loadError, setLoadError] = useState(false);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [d, setD] = useState<Draft>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setD((p) => ({ ...p, [k]: v }));
    if (errors[k]) setErrors((p) => ({ ...p, [k]: '' }));
  };

  // Resume a saved draft
  const loadRole = useCallback(async (id: string) => {
    setLoadingRole(true);
    setLoadError(false);
    const { data, error } = await supabase().from('roles').select('*').eq('id', id).maybeSingle();
    if (error || !data) {
      setLoadError(true);
      setLoadingRole(false);
      return;
    }
    if (!['draft', 'challenge_ready'].includes(data.status)) {
      router.replace(`/company/role?id=${id}`);
      return;
    }
    setD({
      title: data.title ?? '', level: data.level ?? '', location_type: data.location_type ?? '', deadline: data.deadline ?? '',
      problem_statement: data.problem_statement ?? '', first_month_work: data.first_month_work ?? '',
      stack: data.stack ?? [], must_have_skills: data.must_have_skills ?? [], nice_to_have: data.nice_to_have ?? [],
    });
    setLoadingRole(false);
  }, [router]);

  useEffect(() => {
    const id = uuidParam(params.get('id'));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    if (id) loadRole(id);
  }, [params, loadRole]);

  useEffect(() => {
    if (company.status === 'ready' && !company.data) router.replace('/company/onboarding');
  }, [company, router]);

  async function persist(): Promise<string | null> {
    if (company.status !== 'ready' || !company.data) return null;
    const row = {
      title: d.title.trim(),
      level: d.level || null,
      location_type: d.location_type || null,
      deadline: d.deadline || null,
      problem_statement: d.problem_statement.trim() || null,
      first_month_work: d.first_month_work.trim() || null,
      stack: d.stack,
      must_have_skills: d.must_have_skills,
      nice_to_have: d.nice_to_have,
    };
    const sb = supabase();
    if (roleId) {
      const { error } = await sb.from('roles').update(row).eq('id', roleId);
      if (error) throw error;
      return roleId;
    }
    const { data, error } = await sb.from('roles').insert({ ...row, company_id: company.data.id }).select('id').single();
    if (error) throw error;
    setRoleId(data.id);
    router.replace(`/company/new-role?id=${data.id}`, { scroll: false });
    return data.id;
  }

  async function next() {
    const e = validate(step, d);
    setErrors(e);
    if (Object.values(e).some(Boolean)) {
      document.getElementById(Object.keys(e)[0])?.focus();
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const id = await persist();
      if (step === STEPS.length - 1 && id) {
        router.push(`/company/role?id=${id}&generate=1`);
        return;
      }
      setDir(1);
      setStep((s) => s + 1);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setSaveError(friendlyDbError(err as { message?: string; code?: string }));
    } finally {
      setSaving(false);
    }
  }

  function back() {
    setDir(-1);
    setErrors({});
    setStep((s) => Math.max(0, s - 1));
  }

  function goto(i: number) {
    setDir(i > step ? 1 : -1);
    setErrors({});
    setStep(i);
  }

  if (company.status === 'loading' || loadingRole || (company.status === 'ready' && !company.data)) return <PageSkeleton cards={1} />;
  if (company.status === 'error') return <ErrorState onRetry={reload} />;
  if (loadError) return <ErrorState title="Could not load this draft" onRetry={() => roleId && loadRole(roleId)} />;

  const errProps = (k: string) => ({ 'aria-invalid': !!errors[k], 'aria-describedby': errors[k] ? `${k}-error` : `${k}-hint` });

  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-6">
      {/* Stepper */}
      <nav aria-label="Role intake steps">
        <ol className="m-0 flex list-none gap-2 p-0">
          {STEPS.map((s, i) => (
            <li key={s.key} className="flex-1">
              <button
                type="button"
                onClick={() => i < step && goto(i)}
                disabled={i >= step}
                aria-label={`Step ${i + 1}: ${s.label}`}
                aria-current={i === step ? 'step' : undefined}
                className="group flex w-full flex-col gap-2 text-left disabled:cursor-default"
              >
                <span
                  className={cn(
                    'h-2 w-full rounded-chip border-2 border-line',
                    i < step ? 'bg-ink' : i === step ? 'bg-ember' : 'bg-card',
                  )}
                />
                <span className={cn('hidden font-mono text-[11px] font-bold uppercase tracking-[0.04em] sm:block', i === step ? 'text-ink' : 'text-muted', i < step && 'group-hover:underline')}>
                  {s.label}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <div className="flex flex-col gap-2">
        <Eyebrow>
          Step {step + 1} of {STEPS.length} · {STEPS[step].label}
        </Eyebrow>
        <PageTitle>{STEPS[step].question}</PageTitle>
      </div>

      <Card className="overflow-hidden p-5 sm:p-7">
        <AnimatePresence mode="wait" initial={false} custom={dir}>
          <motion.div
            key={step}
            custom={dir}
            initial={{ opacity: 0, x: dir * 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: dir * -16 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="flex flex-col gap-5"
          >
            {step === 0 && (
              <>
                <Field id="title" label="Role title" error={errors.title} hint="Plain and specific works best.">
                  <Input id="title" value={d.title} onChange={(e) => set('title', e.target.value)} placeholder="Junior Full-stack Developer" maxLength={120} {...errProps('title')} />
                </Field>
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field id="level" label="Level" error={errors.level}>
                    <Select value={d.level} onValueChange={(v) => set('level', v)}>
                      <SelectTrigger id="level" {...errProps('level')}>
                        <SelectValue placeholder="Choose one" />
                      </SelectTrigger>
                      <SelectContent>
                        {LEVELS.map((l) => (
                          <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field id="location_type" label="Where they work" error={errors.location_type}>
                    <Select value={d.location_type} onValueChange={(v) => set('location_type', v)}>
                      <SelectTrigger id="location_type" {...errProps('location_type')}>
                        <SelectValue placeholder="Choose one" />
                      </SelectTrigger>
                      <SelectContent>
                        {LOCATION_TYPES.map((l) => (
                          <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                <Field id="deadline" label="Submission deadline" optional error={errors.deadline} hint="You can also set this when you approve the challenge.">
                  <Input id="deadline" type="date" min={today()} value={d.deadline} onChange={(e) => set('deadline', e.target.value)} className="sm:max-w-[240px]" {...errProps('deadline')} />
                </Field>
              </>
            )}

            {step === 1 && (
              <Field
                id="problem_statement"
                label="The problem, in your words"
                error={errors.problem_statement}
                hint="Something your team is actually dealing with. No secrets needed: we turn it into a small, safe version for builders."
              >
                <Textarea
                  id="problem_statement"
                  rows={8}
                  maxLength={4000}
                  value={d.problem_statement}
                  onChange={(e) => set('problem_statement', e.target.value)}
                  placeholder="Every morning, offices book lunch slots. At 11:30 everyone picks 1:00, kitchens overload and riders run late…"
                  {...errProps('problem_statement')}
                />
              </Field>
            )}

            {step === 2 && (
              <Field id="first_month_work" label="Their first month" error={errors.first_month_work} hint="What would they ship or own in the first 30 days?">
                <Textarea
                  id="first_month_work"
                  rows={6}
                  maxLength={3000}
                  value={d.first_month_work}
                  onChange={(e) => set('first_month_work', e.target.value)}
                  placeholder="Ship the new booking screen and the capacity rules behind it."
                  {...errProps('first_month_work')}
                />
              </Field>
            )}

            {step === 3 && (
              <>
                <Field id="stack" label="Your stack" error={errors.stack} hint="Press Enter or comma after each one.">
                  <TagInput id="stack" value={d.stack} onChange={(v) => set('stack', v)} placeholder="Next.js, Postgres…" invalid={!!errors.stack} describedBy={errors.stack ? 'stack-error' : 'stack-hint'} />
                </Field>
                <Field id="must_have_skills" label="Must-have skills" error={errors.must_have_skills} hint="Keep it short: what they truly need on day one.">
                  <TagInput id="must_have_skills" value={d.must_have_skills} onChange={(v) => set('must_have_skills', v)} placeholder="TypeScript, SQL basics…" invalid={!!errors.must_have_skills} describedBy={errors.must_have_skills ? 'must_have_skills-error' : 'must_have_skills-hint'} />
                </Field>
                <Field id="nice_to_have" label="Nice to have" optional>
                  <TagInput id="nice_to_have" value={d.nice_to_have} onChange={(v) => set('nice_to_have', v)} placeholder="Testing, Docker…" />
                </Field>
              </>
            )}

            {step === 4 && (
              <dl className="m-0 flex flex-col divide-y-2 divide-hairline">
                <ReviewRow label="Role" onEdit={() => goto(0)}>
                  <strong>{d.title}</strong>
                  <span className="text-muted">
                    {labelOf(LEVELS, d.level)} · {labelOf(LOCATION_TYPES, d.location_type)}
                    {d.deadline ? ` · closes ${formatDate(d.deadline)}` : ''}
                  </span>
                </ReviewRow>
                <ReviewRow label="The real problem" onEdit={() => goto(1)}>
                  <p className="m-0 whitespace-pre-line">{d.problem_statement}</p>
                </ReviewRow>
                <ReviewRow label="First month" onEdit={() => goto(2)}>
                  <p className="m-0 whitespace-pre-line">{d.first_month_work}</p>
                </ReviewRow>
                <ReviewRow label="Stack & skills" onEdit={() => goto(3)}>
                  <p className="m-0"><span className="text-muted">Stack:</span> {d.stack.join(', ')}</p>
                  <p className="m-0"><span className="text-muted">Must-have:</span> {d.must_have_skills.join(', ')}</p>
                  {d.nice_to_have.length > 0 && <p className="m-0"><span className="text-muted">Nice to have:</span> {d.nice_to_have.join(', ')}</p>}
                </ReviewRow>
              </dl>
            )}
          </motion.div>
        </AnimatePresence>
      </Card>

      {saveError && (
        <p role="alert" className="m-0 font-semibold text-ember-ink">
          {saveError}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {step > 0 ? (
          <Button variant="secondary" onClick={back} disabled={saving}>
            <ArrowLeft aria-hidden="true" /> Back
          </Button>
        ) : (
          <Button asChild variant="ghost">
            <Link href="/company">Cancel</Link>
          </Button>
        )}
        <Button size={step === 4 ? 'lg' : 'md'} variant={step === 4 ? 'ember' : 'primary'} onClick={next} disabled={saving}>
          {saving ? 'Saving…' : step === 4 ? (<><Sparkles aria-hidden="true" /> Generate my challenge</>) : (<>Next <ArrowRight aria-hidden="true" /></>)}
        </Button>
      </div>
      {roleId && (
        <p className="m-0 flex items-center gap-2 text-[13px] text-muted">
          <Check className="size-4" aria-hidden="true" /> Draft saved. You can leave and continue later.
        </p>
      )}
    </div>
  );
}

function ReviewRow({ label, onEdit, children }: { label: string; onEdit: () => void; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
      <div className="flex items-center justify-between gap-3">
        <dt className="font-mono text-[12px] font-bold uppercase tracking-[0.04em] text-ember-ink">{label}</dt>
        <button type="button" onClick={onEdit} className="text-[14px] font-bold underline">
          Edit<span className="sr-only"> {label}</span>
        </button>
      </div>
      <dd className="m-0 flex flex-col gap-1 text-[15px] leading-[1.55]">{children}</dd>
    </div>
  );
}

export default function NewRolePage() {
  return (
    <RequireRole roles={['company', 'admin']}>
      <Container className="py-8 sm:py-12">
        <Suspense fallback={<PageSkeleton cards={1} />}>
          <NewRole />
        </Suspense>
      </Container>
    </RequireRole>
  );
}
