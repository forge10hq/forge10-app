'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase, friendlyDbError } from '@/lib/supabase';
import { useAuth, safeNext } from '@/lib/auth';
import { checkGithubUser, GITHUB_USER_RE, useBuilder } from '@/lib/builder';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/components/ui/toast';
import { RequireRole } from '@/components/forge/RequireRole';
import { Card, Container, Eyebrow, PageTitle } from '@/components/forge/bits';
import { ErrorState, PageSkeleton } from '@/components/forge/states';

const YEARS = Array.from({ length: 12 }, (_, i) => String(new Date().getFullYear() + 3 - i));

function cleanUrl(v: string): string | null | false {
  const t = v.trim();
  if (!t) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    return u.hostname.includes('.') ? u.toString() : false;
  } catch {
    return false;
  }
}

function BuilderOnboarding() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const { session, profile, refreshProfile } = useAuth();
  const { state, reload } = useBuilder();
  const existing = state.status === 'ready' ? state.data : null;

  const [name, setName] = useState('');
  const [github, setGithub] = useState('');
  const [portfolio, setPortfolio] = useState('');
  const [linkedin, setLinkedin] = useState('');
  const [phone, setPhone] = useState('');
  const [college, setCollege] = useState('');
  const [grad, setGrad] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [filled, setFilled] = useState(false);

  // Prefill when editing an existing profile
  useEffect(() => {
    if (filled || state.status !== 'ready') return;
    const b = state.data;
    const links = (b?.links ?? {}) as Record<string, string>;
    /* eslint-disable react-hooks/set-state-in-effect -- one-time prefill from loaded data */
    setName(b?.full_name ?? profile?.full_name ?? '');
    setGithub(b?.github_username ?? '');
    setPortfolio(links.portfolio ?? '');
    setLinkedin(links.linkedin ?? '');
    setPhone(b?.phone_optional ?? '');
    setCollege(b?.college_optional ?? '');
    setGrad(b?.grad_year_optional ? String(b.grad_year_optional) : '');
    setFilled(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [state, filled, profile]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = 'Your name is required.';
    const gh = github.trim().replace(/^@/, '').replace(/^https?:\/\/github\.com\//i, '').replace(/\/$/, '');
    if (!gh) errs.github = 'Your GitHub username is required.';
    else if (!GITHUB_USER_RE.test(gh)) errs.github = 'That is not a valid GitHub username.';
    const p = cleanUrl(portfolio);
    const l = cleanUrl(linkedin);
    if (p === false) errs.portfolio = 'Enter a valid link.';
    if (l === false) errs.linkedin = 'Enter a valid link.';
    if (phone.trim() && !/^\+?[\d\s-]{8,16}$/.test(phone.trim())) errs.phone = 'Enter a valid phone number.';
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setSaving(true);
    if (!existing || existing.github_username !== gh) {
      const check = await checkGithubUser(gh);
      if (check.ok === false) {
        setSaving(false);
        setErrors({ github: check.message });
        return;
      }
    }
    const row = {
      id: session!.user.id,
      full_name: name.trim(),
      github_username: gh,
      links: { ...(p ? { portfolio: p } : {}), ...(l ? { linkedin: l } : {}) },
      phone_optional: phone.trim() || null,
      college_optional: college.trim() || null,
      grad_year_optional: grad ? Number(grad) : null,
    };
    const sb = supabase();
    const { error } = await sb.from('builders').upsert(row);
    if (!error && profile && profile.full_name !== row.full_name) {
      await sb.from('profiles').update({ full_name: row.full_name }).eq('id', profile.id);
      await refreshProfile();
    }
    setSaving(false);
    if (error) {
      toast.error(friendlyDbError(error));
      return;
    }
    toast.success(existing ? 'Profile saved' : 'Welcome to Forge10');
    router.replace(next ?? (existing ? '/builder' : '/challenges'));
  }

  if (state.status === 'loading' || !filled) return <PageSkeleton cards={1} />;
  if (state.status === 'error') return <ErrorState title="Could not load your profile" onRetry={reload} />;

  const err = (k: string) => ({ 'aria-invalid': !!errors[k], 'aria-describedby': errors[k] ? `${k}-error` : undefined });
  return (
    <div className="mx-auto flex max-w-[640px] flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Eyebrow>{existing ? 'Your builder profile' : 'Builder profile'}</Eyebrow>
        <PageTitle>{existing ? 'Edit your profile' : 'Show us where your work lives.'}</PageTitle>
        <p className="m-0 text-[16px] leading-[1.55] text-body">You are judged on the code you submit. This profile only helps companies reach you.</p>
      </div>
      <Card className="p-5 sm:p-7">
        <form className="flex flex-col gap-5" onSubmit={save} noValidate>
          <Field id="name" label="Full name" error={errors.name} hint="Never shown to the AI that scores your work.">
            <Input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} {...err('name')} />
          </Field>
          <Field id="github" label="GitHub username" error={errors.github}>
            <Input id="github" autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="your-handle" value={github} onChange={(e) => setGithub(e.target.value)} {...err('github')} />
          </Field>
          <Field id="portfolio" label="Portfolio or personal site" optional error={errors.portfolio}>
            <Input id="portfolio" inputMode="url" value={portfolio} onChange={(e) => setPortfolio(e.target.value)} placeholder="you.dev" {...err('portfolio')} />
          </Field>
          <Field id="linkedin" label="LinkedIn" optional error={errors.linkedin}>
            <Input id="linkedin" inputMode="url" value={linkedin} onChange={(e) => setLinkedin(e.target.value)} placeholder="linkedin.com/in/you" {...err('linkedin')} />
          </Field>
          <Field id="phone" label="Phone" optional error={errors.phone} hint="Only for interview scheduling.">
            <Input id="phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" {...err('phone')} />
          </Field>

          <fieldset className="m-0 flex flex-col gap-4 rounded-card border-2 border-dashed border-stone p-4">
            <legend className="px-1 font-mono text-[12px] font-bold uppercase tracking-[0.04em]">Optional · not used for scoring</legend>
            <p className="m-0 text-[14px] leading-[1.5] text-body">
              College details are only for logistics. They are never sent to the AI and never affect your score.
            </p>
            <Field id="college" label="College" optional>
              <Input id="college" value={college} onChange={(e) => setCollege(e.target.value)} maxLength={200} />
            </Field>
            <Field id="grad" label="Graduation year" optional>
              <Select value={grad} onValueChange={setGrad}>
                <SelectTrigger id="grad" className="sm:max-w-[200px]">
                  <SelectValue placeholder="Choose a year" />
                </SelectTrigger>
                <SelectContent>
                  {YEARS.map((y) => (
                    <SelectItem key={y} value={y}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </fieldset>

          <div>
            <Button type="submit" size="lg" disabled={saving}>
              {saving ? 'Saving…' : existing ? 'Save profile' : 'Save and see challenges'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

export default function Page() {
  return (
    <RequireRole roles={['builder']}>
      <Container className="py-8 sm:py-12">
        <Suspense fallback={<PageSkeleton cards={1} />}>
          <BuilderOnboarding />
        </Suspense>
      </Container>
    </RequireRole>
  );
}
