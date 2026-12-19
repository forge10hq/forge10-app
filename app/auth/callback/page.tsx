'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { homeFor, safeNext } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Container } from '@/components/forge/bits';
import { EmptyState, Forging } from '@/components/forge/states';

/**
 * Magic-link landing page. supabase-js (PKCE, detectSessionInUrl) exchanges ?code= for a session
 * on load; we wait for it, then route by profile.
 */
function CallbackInner() {
  const params = useSearchParams();
  const router = useRouter();
  const [timedOut, setTimedOut] = useState(false);
  const urlError = params.get('error_description') || params.get('error');
  const failed = urlError
    ? /expired|invalid/i.test(urlError)
      ? 'This sign-in link has expired or was already used.'
      : 'This sign-in link did not work.'
    : timedOut
      ? 'We could not finish signing you in. Open the link in the same browser you requested it from.'
      : null;

  useEffect(() => {
    if (urlError) return;
    let done = false;
    const sb = supabase();

    async function route() {
      const { data } = await sb.auth.getSession();
      if (!data.session || done) return false;
      done = true;
      const { data: profile } = await sb.from('profiles').select('*').eq('id', data.session.user.id).maybeSingle();
      const next = safeNext(params.get('next'));
      const as = params.get('as');
      if (!profile) {
        const q = new URLSearchParams();
        if (as) q.set('as', as);
        if (next) q.set('next', next);
        router.replace(`/onboarding${q.size ? `?${q}` : ''}`);
      }
      else router.replace(next ?? homeFor(profile));
      return true;
    }

    const { data: sub } = sb.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN') setTimeout(route, 0);
    });
    route();
    const timeout = setTimeout(() => {
      if (!done) setTimedOut(true);
    }, 10_000);
    return () => {
      sub.subscription.unsubscribe();
      clearTimeout(timeout);
    };
  }, [params, router, urlError]);

  return (
    <Container className="py-16">
      {failed ? (
        <EmptyState
          title="Sign-in did not work"
          body={failed}
          action={
            <Button asChild>
              <Link href="/signin">Send a new link</Link>
            </Button>
          }
        />
      ) : (
        <div className="flex justify-center py-10">
          <Forging label="Signing you in" />
        </div>
      )}
    </Container>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense>
      <CallbackInner />
    </Suspense>
  );
}
