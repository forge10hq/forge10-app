'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, type Tables } from './supabase';

type AuthState = {
  loading: boolean;
  session: Session | null;
  profile: Tables<'profiles'> | null;
  /** True when profile could not be loaded because of a network/server error (not "no profile"). */
  profileError: boolean;
  refreshProfile: () => Promise<Tables<'profiles'> | null>;
  signOut: () => Promise<void>;
};

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Tables<'profiles'> | null>(null);
  const [profileError, setProfileError] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (uid: string | undefined) => {
    if (!uid) {
      setProfile(null);
      return null;
    }
    const { data, error } = await supabase().from('profiles').select('*').eq('id', uid).maybeSingle();
    setProfileError(!!error);
    setProfile(data ?? null);
    return data ?? null;
  }, []);

  useEffect(() => {
    let active = true;
    const sb = supabase();
    sb.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      await loadProfile(data.session?.user.id);
      if (active) setLoading(false);
    });
    const { data: sub } = sb.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        // defer: never await Supabase calls inside this callback
        setTimeout(() => loadProfile(s?.user.id).finally(() => setLoading(false)), 0);
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const value = useMemo<AuthState>(
    () => ({
      loading,
      session,
      profile,
      profileError,
      refreshProfile: () => loadProfile(session?.user.id),
      signOut: async () => {
        await supabase().auth.signOut();
        setProfile(null);
      },
    }),
    [loading, session, profile, profileError, loadProfile],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside <AuthProvider>');
  return v;
}

/** Where a signed-in user belongs by default. */
export function homeFor(profile: Tables<'profiles'> | null): string {
  if (!profile) return '/onboarding';
  if (profile.role === 'admin') return '/admin';
  if (profile.role === 'company') return '/company';
  return '/builder';
}

/** Only allow internal redirect targets (no open redirects). */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return null;
  return next;
}
