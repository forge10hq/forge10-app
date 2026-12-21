'use client';
import { useEffect, useRef, useState } from 'react';
import { callFunction, supabase } from '@/lib/supabase';
import { Container } from '@/components/forge/bits';
import { EmptyState, Forging } from '@/components/forge/states';

type GuestSession = { interview_id: string; access_token: string; refresh_token: string };

/**
 * Interview guest link: /guest#t=<token>. The token stays in the URL fragment, so it never reaches a server log
 * or a Referer header. The `guest` function checks it and returns a session for the invited builder; then the
 * interview page loads fresh, so the auth provider starts already signed in.
 */
export default function GuestPage() {
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = new URLSearchParams(window.location.hash.slice(1)).get('t') ?? '';
    (async () => {
      try {
        if (!token) throw new Error('This interview link is incomplete. Copy the whole link and open it again.');
        const r = await callFunction<GuestSession>('guest', { token });
        const { error: err } = await supabase().auth.setSession({ access_token: r.access_token, refresh_token: r.refresh_token });
        if (err) throw new Error('Could not open the interview. Please try again.');
        window.location.replace(`/interview?id=${r.interview_id}`);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not open the interview. Please try again.');
      }
    })();
  }, []);

  return (
    <Container className="py-16">
      {error ? (
        <EmptyState title="This interview link did not open" body={error} />
      ) : (
        <div className="flex justify-center py-10">
          <Forging label="Opening your interview" />
        </div>
      )}
    </Container>
  );
}
