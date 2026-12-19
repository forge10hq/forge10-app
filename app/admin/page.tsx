'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase, type Tables } from '@/lib/supabase';
import { formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { RequireRole } from '@/components/forge/RequireRole';
import { Container, Eyebrow, PageTitle } from '@/components/forge/bits';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/forge/states';
import { RoleStatusChip } from '@/components/forge/StatusChip';

type RoleRow = Pick<Tables<'roles'>, 'id' | 'title' | 'status' | 'created_at'> & { companies: { name: string } | null };
type LogRow = Pick<Tables<'ai_logs'>, 'id' | 'prompt_name' | 'model' | 'latency_ms' | 'input_tokens' | 'output_tokens' | 'ok' | 'error' | 'created_at'>;

function Admin() {
  const [state, setState] = useState<{ status: 'loading' | 'error' | 'ready'; roles: RoleRow[]; logs: LogRow[] }>({ status: 'loading', roles: [], logs: [] });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: 'loading' }));
    const sb = supabase();
    const [roles, logs] = await Promise.all([
      sb.from('roles').select('id, title, status, created_at, companies(name)').order('created_at', { ascending: false }).limit(100),
      sb.from('ai_logs').select('id, prompt_name, model, latency_ms, input_tokens, output_tokens, ok, error, created_at').order('created_at', { ascending: false }).limit(20),
    ]);
    if (roles.error || logs.error) setState({ status: 'error', roles: [], logs: [] });
    else setState({ status: 'ready', roles: (roles.data ?? []) as RoleRow[], logs: logs.data ?? [] });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);

  if (state.status === 'loading') return <PageSkeleton />;
  if (state.status === 'error') return <ErrorState title="Could not load admin data" onRetry={load} />;

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-2">
        <Eyebrow>Forge10 admin</Eyebrow>
        <PageTitle>All roles</PageTitle>
        <p className="m-0 text-[15px] text-muted">Screening runs the AI screeners and sends interview invites. Shortlist builds the report, publishes it to the company and closes the role.</p>
      </div>

      {state.roles.length === 0 ? (
        <EmptyState title="No roles yet" body="Roles appear here as soon as a company starts the intake form." />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Role</TableHead>
              <TableHead>Company</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="text-right">Open</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {state.roles.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <Link href={`/company/role?id=${r.id}`} className="font-bold underline">
                    {r.title}
                  </Link>
                </TableCell>
                <TableCell>{r.companies?.name ?? '—'}</TableCell>
                <TableCell>
                  <RoleStatusChip status={r.status} />
                </TableCell>
                <TableCell className="font-mono text-[13px]">{formatDate(r.created_at)}</TableCell>
                <TableCell className="text-right">
                  {['live', 'screening', 'interviewing', 'shortlisted', 'closed'].includes(r.status) ? (
                    <span className="inline-flex flex-wrap justify-end gap-x-2">
                      <Link href={`/admin/screening?role=${r.id}`} className="inline-flex min-h-11 items-center px-1 font-bold underline">
                        Screening
                      </Link>
                      <Link href={`/admin/shortlist?role=${r.id}`} className="inline-flex min-h-11 items-center px-1 font-bold underline">
                        Shortlist
                      </Link>
                    </span>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <section aria-labelledby="logs-h" className="flex flex-col gap-4">
        <h2 id="logs-h" className="m-0 font-display text-[24px] font-extrabold tracking-[-0.02em]">
          Recent AI calls
        </h2>
        <Link href="/admin/prompts" className="w-fit font-mono text-[13px] font-bold underline">
          All AI calls, prompts and error rates
        </Link>
        {state.logs.length === 0 ? (
          <EmptyState title="No AI calls yet" body="Every AI call is logged here with model, tokens and latency." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Prompt</TableHead>
                <TableHead>Result</TableHead>
                <TableHead className="text-right">Tokens in / out</TableHead>
                <TableHead className="text-right">Latency</TableHead>
                <TableHead>When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.logs.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>
                    <span className="font-mono text-[13px]">{l.prompt_name}</span>
                    <span className="block font-mono text-[11px] text-muted">{l.model}</span>
                  </TableCell>
                  <TableCell>
                    {l.ok ? <Badge tone="ok">OK</Badge> : <Badge tone="bad" title={l.error ?? undefined}>Failed</Badge>}
                  </TableCell>
                  <TableCell className="text-right font-mono text-[13px] tabular-nums">
                    {l.input_tokens ?? '—'} / {l.output_tokens ?? '—'}
                  </TableCell>
                  <TableCell className="text-right font-mono text-[13px] tabular-nums">{l.latency_ms != null ? `${(l.latency_ms / 1000).toFixed(1)}s` : '—'}</TableCell>
                  <TableCell className="font-mono text-[13px]">{new Date(l.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}

export default function AdminPage() {
  return (
    <RequireRole roles={['admin']}>
      <Container className="py-10">
        <Admin />
      </Container>
    </RequireRole>
  );
}
