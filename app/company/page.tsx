'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Plus } from 'lucide-react';
import { motion } from 'motion/react';
import { supabase, type Tables } from '@/lib/supabase';
import { useMyCompany, LEVELS, labelOf } from '@/lib/company';
import { formatDate } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { RequireRole } from '@/components/forge/RequireRole';
import { Container, Eyebrow, PageTitle } from '@/components/forge/bits';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/forge/states';
import { RoleStatusChip } from '@/components/forge/StatusChip';

type Role = Pick<Tables<'roles'>, 'id' | 'title' | 'level' | 'status' | 'deadline' | 'created_at'>;

function Dashboard() {
  const router = useRouter();
  const { state: company, reload: reloadCompany } = useMyCompany();
  const [roles, setRoles] = useState<{ status: 'loading' | 'error' | 'ready'; data: Role[] }>({ status: 'loading', data: [] });

  const companyId = company.status === 'ready' ? company.data?.id : undefined;

  const loadRoles = useCallback(async () => {
    if (!companyId) return;
    setRoles({ status: 'loading', data: [] });
    const { data, error } = await supabase()
      .from('roles')
      .select('id, title, level, status, deadline, created_at')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false });
    setRoles(error ? { status: 'error', data: [] } : { status: 'ready', data: data ?? [] });
  }, [companyId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    loadRoles();
  }, [loadRoles]);

  useEffect(() => {
    if (company.status === 'ready' && !company.data) router.replace('/company/onboarding');
  }, [company, router]);

  if (company.status === 'loading' || (company.status === 'ready' && !company.data)) return <PageSkeleton />;
  if (company.status === 'error') return <ErrorState title="Could not load your company" onRetry={reloadCompany} />;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <Eyebrow>{company.data!.name}</Eyebrow>
          <PageTitle>Your roles</PageTitle>
        </div>
        <Button asChild>
          <Link href="/company/new-role">
            <Plus aria-hidden="true" /> New role
          </Link>
        </Button>
      </div>

      {roles.status === 'loading' && <PageSkeleton cards={3} />}
      {roles.status === 'error' && <ErrorState title="Could not load your roles" onRetry={loadRoles} />}
      {roles.status === 'ready' && roles.data.length === 0 && (
        <EmptyState
          title="No roles yet"
          body="Describe the role and one real problem your team is facing. Forge10 turns it into a challenge builders can solve in a weekend."
          action={
            <Button asChild variant="ember">
              <Link href="/company/new-role">Describe your first role</Link>
            </Button>
          }
        />
      )}
      {roles.status === 'ready' && roles.data.length > 0 && (
        <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {roles.data.map((r, i) => (
            <motion.li
              key={r.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: Math.min(i * 0.04, 0.2) }}
            >
              <Link
                href={r.status === 'draft' ? `/company/new-role?id=${r.id}` : `/company/role?id=${r.id}`}
                className="lift flex h-full flex-col gap-4 rounded-card border-2 border-line bg-card p-5 no-underline [--sh:4px]"
              >
                <div className="flex items-start justify-between gap-3">
                  <RoleStatusChip status={r.status} />
                  <span className="font-mono text-[12px] text-muted">{formatDate(r.created_at)}</span>
                </div>
                <h2 className="m-0 font-display text-[22px] font-extrabold leading-tight tracking-[-0.02em]">{r.title}</h2>
                <div className="mt-auto flex items-center justify-between gap-3 text-[14px] text-muted">
                  <span>
                    {labelOf(LEVELS, r.level)}
                    {r.deadline ? ` · closes ${formatDate(r.deadline)}` : ''}
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold text-ink">
                    {r.status === 'draft' ? 'Continue' : 'Open'} <ArrowRight className="size-4" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            </motion.li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function CompanyPage() {
  return (
    <RequireRole roles={['company', 'admin']}>
      <Container className="py-10">
        <Dashboard />
      </Container>
    </RequireRole>
  );
}
