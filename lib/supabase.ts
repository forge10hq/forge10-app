'use client';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { env, isLocalSupabase } from './env';

let client: SupabaseClient<Database> | null = null;

/** Browser Supabase client (anon key; RLS does the access control). PKCE flow for magic links. */
export function supabase(): SupabaseClient<Database> {
  if (!client) {
    if (!env.supabaseUrl || !env.supabaseAnonKey) {
      throw new Error('Supabase is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local');
    }
    client = createClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
      auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
    });
  }
  return client;
}

export type Tables<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Row'];
export type Enums<T extends keyof Database['public']['Enums']> = Database['public']['Enums'][T];

/** Call an Edge Function and turn its { error: { message } } body into a friendly Error. */
export async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  if (env.functionsUrl && isLocalSupabase) return callLocalFunction<T>(name, body);
  const { data, error } = await supabase().functions.invoke(name, { body });
  if (error) {
    let message = 'Something went wrong. Please try again.';
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const payload = await ctx.json();
        if (payload?.error?.message) message = payload.error.message;
      } catch {
        /* keep default */
      }
    } else if (error.name === 'FunctionsFetchError') {
      message = 'Could not reach the server. Check your connection and try again.';
    }
    throw new Error(message);
  }
  return data as T;
}

/** Local dev: the function is served by Deno directly (scripts/dev-function.sh), outside the Supabase gateway. */
async function callLocalFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data: s } = await supabase().auth.getSession();
  let res: Response;
  try {
    res = await fetch(`${env.functionsUrl.replace(/\/$/, '')}/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', apikey: env.supabaseAnonKey, authorization: `Bearer ${s.session?.access_token ?? env.supabaseAnonKey}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.');
  }
  const payload = await res.json().catch(() => null);
  if (!res.ok) throw new Error(payload?.error?.message ?? 'Something went wrong. Please try again.');
  return payload as T;
}

/** Map Postgres/PostgREST errors to plain English. Never show raw error text. */
export function friendlyDbError(err: { message?: string; code?: string } | null | undefined): string {
  if (!err) return 'Something went wrong. Please try again.';
  const m = err.message ?? '';
  if (err.code === '42501' || /row-level security|permission/i.test(m)) return 'You do not have access to do that.';
  if (err.code === '23505') return 'That already exists.';
  if (err.code === '23514') return 'One of the fields is too long or not allowed.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Could not reach the server. Check your connection and try again.';
  // our own RPC exceptions are written for humans
  if (err.code === '22023' || err.code === 'P0002') return m;
  return 'Something went wrong. Please try again.';
}
