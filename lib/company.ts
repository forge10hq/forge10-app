'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabase, type Tables } from './supabase';
import { useAuth } from './auth';

type State<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: T };

/** The signed-in user's own company (admins see all companies through RLS, so filter by owner). */
export function useMyCompany() {
  const { session } = useAuth();
  const uid = session?.user.id;
  const [state, setState] = useState<State<Tables<'companies'> | null>>({ status: 'loading' });

  const load = useCallback(async () => {
    if (!uid) return;
    setState({ status: 'loading' });
    const { data, error } = await supabase()
      .from('companies')
      .select('*')
      .eq('owner_id', uid)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    setState(error ? { status: 'error' } : { status: 'ready', data });
  }, [uid]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);

  return { state, reload: load };
}

export const SIZE_BANDS = [
  { value: '1-10', label: '1–10 people' },
  { value: '11-25', label: '11–25 people' },
  { value: '26-50', label: '26–50 people' },
  { value: '51+', label: '51+ people' },
] as const;

export const LEVELS = [
  { value: 'intern', label: 'Intern' },
  { value: 'fresher', label: 'Fresher' },
  { value: '0-1', label: '0–1 years' },
  { value: '1-2', label: '1–2 years' },
] as const;

export const LOCATION_TYPES = [
  { value: 'remote', label: 'Remote' },
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'onsite', label: 'On-site' },
] as const;

export const labelOf = (list: readonly { value: string; label: string }[], v: string | null | undefined) =>
  list.find((x) => x.value === v)?.label ?? '—';
