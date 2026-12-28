'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Briefcase, Hammer } from 'lucide-react';
import { supabase, friendlyDbError } from '@/lib/supabase';
import { useAuth, homeFor, safeNext } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Container, Eyebrow, PageTitle } from '@/components/forge/bits';
import { PageSkeleton } from '@/components/forge/states';

type Choice = 'company' | 'builder';

const choices: { value: Choice; title: string; body: string; Icon: typeof Briefcase }[] = [
  { value: 'company', title: "I'm hiring", body: 'Describe a role and a real problem. Get a shortlist of builders who solved it.', Icon: Briefcase },
  { value: 'builder', title: "I'm a builder", body: 'Solve real startup challenges. Get judged on your work, not your college.', Icon: Hammer },
];

function OnboardingInner() {
  const params = useSearchParams();
  const router = useRouter();
  const { loading, session, profile, refreshProfile } = useAuth();
  const initial = params.get('as');
  const next = safeNext(params.get('next'));
  const [choice, setChoice] = useState<Choice | null>(initial === 'company' || initial === 'builder' ? initial : null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!session) router.replace('/signin?next=/onboarding');
    else if (profile && !saving) router.replace(homeFor(profile));
  }, [loading, session, profile, router, saving]);

  async function save() {
    if (!choice) {
      setError('Pick one to continue.');
      return;
    }
    setSaving(true);
    setError(null);
    const { error: err } = await supabase().rpc('create_profile', { p_role: choice, p_full_name: name.trim() || undefined });
    if (err) {
      setSaving(false);
      setError(friendlyDbError(err));
      return;
    }
    const p = await refreshProfile();
    if (p?.role === 'company') router.replace('/company/onboarding');
    else if (p?.role === 'builder') router.replace(next ? `/builder/onboarding?next=${encodeURIComponent(next)}` : '/builder/onboarding');
    else router.replace(homeFor(p));
  }

  if (loading || !session || profile) {
    return (
      <Container className="py-10">
        <PageSkeleton cards={2} />
      </Container>
    );
  }

  return (
    <Container className="max-w-[820px] py-10 sm:py-14">
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-3">
          <Eyebrow>Welcome to Forge10</Eyebrow>
          <PageTitle>What brings you here?</PageTitle>
        </div>

        <fieldset className="m-0 grid gap-4 border-0 p-0 sm:grid-cols-2">
          <legend className="sr-only">Choose your account type</legend>
          {choices.map(({ value, title, body, Icon }) => {
            const active = choice === value;
            return (
              <label
                key={value}
                className={cn(
                  'lift relative flex cursor-pointer flex-col gap-3 rounded-card border-2 border-line bg-card p-6 [--sh:4px] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-4 has-[:focus-visible]:outline-ink',
                  active && 'bg-ember/15 [--sh:6px] [--shc:#f97316]',
                )}
              >
                <input
                  type="radio"
                  name="role"
                  value={value}
                  checked={active}
                  onChange={() => {
                    setChoice(value);
                    setError(null);
                  }}
                  className="sr-only"
                />
                <Icon className="size-8" aria-hidden="true" />
                <span className="font-display text-[26px] font-extrabold tracking-[-0.02em]">{title}</span>
                <span className="text-[15px] leading-[1.5] text-body">{body}</span>
                {active && (
                  <span className="absolute right-4 top-4 rounded-chip border-2 border-line bg-ember px-2 text-coal font-mono text-[11px] font-bold uppercase">
                    Selected
                  </span>
                )}
              </label>
            );
          })}
        </fieldset>

        <Field id="full_name" label="Your name" optional hint="Shown to the Forge10 team. You can change it later.">
          <Input id="full_name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        </Field>

        {error && (
          <p role="alert" className="m-0 font-semibold text-ember-ink">
            {error}
          </p>
        )}
        <div>
          <Button size="lg" onClick={save} disabled={saving}>
            {saving ? 'Setting up…' : 'Continue'}
          </Button>
        </div>
      </div>
    </Container>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense>
      <OnboardingInner />
    </Suspense>
  );
}
