'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { MailCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth, homeFor, safeNext } from '@/lib/auth';
import { isLocalSupabase } from '@/lib/env';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Card, Container, Eyebrow, PageTitle } from '@/components/forge/bits';

const RESEND_SECONDS = 60;

function SignInWithParams() {
  const params = useSearchParams();
  return <SignInInner as={params.get('as')} next={safeNext(params.get('next'))} />;
}

/** Rendered in the static HTML too (Suspense fallback with defaults), so the form paints before JavaScript loads. */
function SignInInner({ as, next }: { as: string | null; next: string | null }) {
  const router = useRouter();
  const { session, profile, loading } = useAuth();

  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (!loading && session) router.replace(next ?? homeFor(profile));
  }, [loading, session, profile, next, router]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function send(target: string) {
    setError(null);
    const clean = target.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setError('Enter a valid email address.');
      return;
    }
    setSending(true);
    const callback = new URL('/auth/callback', window.location.origin);
    if (next) callback.searchParams.set('next', next);
    if (as === 'company' || as === 'builder') callback.searchParams.set('as', as);
    const { error: err } = await supabase().auth.signInWithOtp({
      email: clean,
      options: { emailRedirectTo: callback.toString(), shouldCreateUser: true },
    });
    setSending(false);
    if (err) {
      setError(
        err.status === 429
          ? 'Too many sign-in emails were sent. Wait a few minutes and try again.'
          : 'We could not send the sign-in link. Please try again.',
      );
      return;
    }
    setSentTo(clean);
    setCooldown(RESEND_SECONDS);
  }

  const heading = as === 'company' ? 'Start hiring on real work' : as === 'builder' ? 'Get judged on your work' : 'Sign in to Forge10';

  return (
    <div className="graph-paper min-h-full border-b-2 border-line">
      <Container className="flex justify-center py-12 sm:py-20">
        <Card className="w-full max-w-[480px] p-6 sm:p-8">
          <AnimatePresence mode="wait" initial={false}>
            {!sentTo ? (
              <motion.form
                key="form"
                initial={{ y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="flex flex-col gap-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  send(email);
                }}
                noValidate
              >
                <div className="flex flex-col gap-2">
                  <Eyebrow>Magic link · no password</Eyebrow>
                  <PageTitle className="text-[32px]">{heading}</PageTitle>
                  <p className="m-0 text-[15px] leading-[1.5] text-body">
                    Enter your email and we will send you a one-tap sign-in link.
                  </p>
                </div>
                <Field id="email" label="Email" error={error}>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    placeholder="you@startup.in"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    aria-invalid={!!error}
                    aria-describedby={error ? 'email-error' : undefined}
                    required
                  />
                </Field>
                <Button type="submit" size="lg" disabled={sending}>
                  {sending ? 'Sending…' : 'Send sign-in link'}
                </Button>
              </motion.form>
            ) : (
              <motion.div
                key="sent"
                initial={{ y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="flex flex-col gap-4"
                role="status"
              >
                <MailCheck className="size-10" aria-hidden="true" />
                <PageTitle className="text-[30px]">Check your inbox</PageTitle>
                <p className="m-0 text-[16px] leading-[1.5] text-body">
                  We sent a sign-in link to <strong className="text-ink">{sentTo}</strong>. Open it in this same browser.
                </p>
                {isLocalSupabase && (
                  <p className="m-0 rounded-btn border-2 border-dashed border-stone bg-paper p-3 text-[14px] text-body">
                    Local development: emails land in the test inbox at{' '}
                    <a href="http://127.0.0.1:54324" target="_blank" rel="noreferrer" className="font-bold underline">
                      127.0.0.1:54324
                    </a>
                    .
                  </p>
                )}
                {error && (
                  <p role="alert" className="m-0 text-[14px] font-semibold text-ember-ink">
                    {error}
                  </p>
                )}
                <div className="flex flex-wrap gap-3">
                  <Button variant="secondary" disabled={cooldown > 0 || sending} onClick={() => send(sentTo)}>
                    {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend link'}
                  </Button>
                  <Button variant="ghost" onClick={() => setSentTo(null)}>
                    Use a different email
                  </Button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </Card>
      </Container>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense fallback={<SignInInner as={null} next={null} />}>
      <SignInWithParams />
    </Suspense>
  );
}
