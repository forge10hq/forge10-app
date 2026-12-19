'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase, friendlyDbError } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { SIZE_BANDS, useMyCompany } from '@/lib/company';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RequireRole } from '@/components/forge/RequireRole';
import { Card, Container, Eyebrow, PageTitle } from '@/components/forge/bits';
import { ErrorState, PageSkeleton } from '@/components/forge/states';

function normaliseUrl(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  const withProto = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withProto);
    return u.hostname.includes('.') ? u.toString() : null;
  } catch {
    return null;
  }
}

function CompanyOnboarding() {
  const router = useRouter();
  const { session } = useAuth();
  const { state, reload } = useMyCompany();
  const [name, setName] = useState('');
  const [website, setWebsite] = useState('');
  const [size, setSize] = useState<string>('');
  const [about, setAbout] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (state.status === 'ready' && state.data) router.replace('/company');
  }, [state, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Company name is required.';
    const url = normaliseUrl(website);
    if (website.trim() && !url) next.website = 'Enter a valid website, like startup.in';
    if (!size) next.size = 'Pick your team size.';
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    setFormError(null);
    const { error } = await supabase()
      .from('companies')
      .insert({ owner_id: session!.user.id, name: name.trim(), website: url, size_band: size, about: about.trim() || null });
    setSaving(false);
    if (error) {
      setFormError(friendlyDbError(error));
      return;
    }
    router.replace('/company/new-role');
  }

  if (state.status === 'loading' || (state.status === 'ready' && state.data)) {
    return <PageSkeleton cards={1} />;
  }
  if (state.status === 'error') return <ErrorState title="Could not load your company" onRetry={reload} />;

  return (
    <div className="mx-auto flex max-w-[640px] flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Eyebrow>Step 1 of 2 · Your company</Eyebrow>
        <PageTitle>Tell builders who you are.</PageTitle>
        <p className="m-0 text-[16px] leading-[1.55] text-body">
          Builders see your company name next to your challenge. The rest helps us shape a realistic brief.
        </p>
      </div>
      <Card className="p-5 sm:p-7">
        <form className="flex flex-col gap-5" onSubmit={submit} noValidate>
          <Field id="name" label="Company name" error={errors.name}>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="organization" aria-invalid={!!errors.name} aria-describedby={errors.name ? 'name-error' : undefined} />
          </Field>
          <Field id="website" label="Website" optional error={errors.website}>
            <Input id="website" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="startup.in" inputMode="url" aria-invalid={!!errors.website} aria-describedby={errors.website ? 'website-error' : undefined} />
          </Field>
          <Field id="size" label="Team size" error={errors.size}>
            <Select value={size} onValueChange={setSize}>
              <SelectTrigger id="size" aria-invalid={!!errors.size} aria-describedby={errors.size ? 'size-error' : undefined}>
                <SelectValue placeholder="Choose one" />
              </SelectTrigger>
              <SelectContent>
                {SIZE_BANDS.map((b) => (
                  <SelectItem key={b.value} value={b.value}>
                    {b.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field id="about" label="What does your company do?" optional hint="Two or three sentences is plenty.">
            <Textarea id="about" value={about} onChange={(e) => setAbout(e.target.value)} maxLength={2000} rows={4} />
          </Field>
          {formError && (
            <p role="alert" className="m-0 font-semibold text-ember-ink">
              {formError}
            </p>
          )}
          <div>
            <Button type="submit" size="lg" disabled={saving}>
              {saving ? 'Saving…' : 'Save and describe a role'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

export default function Page() {
  return (
    <RequireRole roles={['company', 'admin']}>
      <Container className="py-10 sm:py-14">
        <CompanyOnboarding />
      </Container>
    </RequireRole>
  );
}
