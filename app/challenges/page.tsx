'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import { ArrowRight, Clock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { LEVELS, LOCATION_TYPES, labelOf } from '@/lib/company';
import { formatDate } from '@/lib/utils';
import { Container, Eyebrow, PageTitle } from '@/components/forge/bits';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/forge/states';

type Row = {
  id: string;
  title: string;
  time_limit_hours: number;
  role_title: string;
  level: string | null;
  location_type: string | null;
  stack: string[];
  deadline: string | null;
  company_name: string;
};

export default function ChallengesPage() {
  const [state, setState] = useState<{ status: 'loading' | 'error' | 'ready'; rows: Row[] }>({ status: 'loading', rows: [] });
  const load = useCallback(async () => {
    setState({ status: 'loading', rows: [] });
    const { data, error } = await supabase().rpc('public_challenges');
    setState(error ? { status: 'error', rows: [] } : { status: 'ready', rows: (data ?? []) as Row[] });
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);

  return (
    <Container className="flex flex-col gap-8 py-8 sm:py-12">
      <div className="flex flex-col gap-2">
        <Eyebrow>Live challenges</Eyebrow>
        <PageTitle>Real startup problems. Judged on your work.</PageTitle>
        <p className="m-0 max-w-[60ch] text-[16px] leading-[1.55] text-body">
          Pick a challenge, build it in your own GitHub repo, and submit before the deadline. Your college never affects your score.
        </p>
      </div>

      {state.status === 'loading' && <PageSkeleton cards={3} />}
      {state.status === 'error' && <ErrorState title="Could not load challenges" onRetry={load} />}
      {state.status === 'ready' && state.rows.length === 0 && (
        <EmptyState title="No live challenges right now" body="New challenges open every few weeks. Check back soon." />
      )}
      {state.status === 'ready' && state.rows.length > 0 && (
        <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-2">
          {state.rows.map((c, i) => (
            <motion.li key={c.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: Math.min(i * 0.05, 0.25) }}>
              <Link href={`/challenge?id=${c.id}`} className="lift flex h-full flex-col gap-4 rounded-card border-2 border-line bg-card p-5 no-underline [--sh:4px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[12px] font-bold uppercase tracking-[0.04em] text-ember-ink">{c.company_name}</span>
                  <span className="inline-flex items-center gap-1 font-mono text-[12px] text-muted">
                    <Clock className="size-3.5" aria-hidden="true" /> {c.time_limit_hours}h
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <h2 className="m-0 font-display text-[22px] font-extrabold leading-tight tracking-[-0.02em]">{c.title}</h2>
                  <p className="m-0 text-[15px] text-body">
                    {c.role_title} · {labelOf(LEVELS, c.level)} · {labelOf(LOCATION_TYPES, c.location_type)}
                  </p>
                </div>
                {c.stack.length > 0 && (
                  <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="Stack">
                    {c.stack.slice(0, 6).map((s) => (
                      <li key={s} className="rounded-chip border-2 border-hairline bg-paper px-2 py-[2px] font-mono text-[12px] font-bold">
                        {s}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-auto flex items-center justify-between gap-3 border-t-2 border-hairline pt-3 text-[14px]">
                  <span className="text-muted">{c.deadline ? `Closes ${formatDate(c.deadline)}` : 'Open'}</span>
                  <span className="inline-flex items-center gap-1 font-bold">
                    View challenge <ArrowRight className="size-4" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            </motion.li>
          ))}
        </ul>
      )}
    </Container>
  );
}
