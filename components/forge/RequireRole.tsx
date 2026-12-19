'use client';
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth, homeFor } from '@/lib/auth';
import type { Enums } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Container } from './bits';
import { EmptyState, ErrorState, PageSkeleton } from './states';

/**
 * Client-side page guard (static export: no middleware). RLS is the real protection;
 * this only routes people to the right place.
 */
export function RequireRole({ roles, children }: { roles: Enums<'user_role'>[]; children: React.ReactNode }) {
  const { loading, session, profile, profileError, refreshProfile } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (loading) return;
    if (!session) {
      const next = typeof window !== 'undefined' ? window.location.pathname + window.location.search : pathname;
      router.replace(`/signin?next=${encodeURIComponent(next)}`);
    } else if (!profile && !profileError) {
      router.replace('/onboarding');
    }
  }, [loading, session, profile, profileError, router, pathname]);

  if (loading || !session || (!profile && !profileError)) {
    return (
      <Container className="py-10">
        <PageSkeleton />
      </Container>
    );
  }
  if (profileError || !profile) {
    return (
      <Container className="py-10">
        <ErrorState title="Could not load your account" onRetry={() => refreshProfile()} />
      </Container>
    );
  }
  if (!roles.includes(profile.role)) {
    return (
      <Container className="py-10">
        <EmptyState
          title="This page is not for your account"
          body="You are signed in with a different kind of account. Head back to your own dashboard."
          action={
            <Button onClick={() => router.push(homeFor(profile))} variant="secondary">
              Go to my dashboard
            </Button>
          }
        />
      </Container>
    );
  }
  return <>{children}</>;
}
