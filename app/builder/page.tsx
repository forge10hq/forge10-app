'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'motion/react';
import { ArrowRight, Pencil } from 'lucide-react';
import { supabase, type Enums } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { builderStatus, openInterview, useBuilder, type MyFeedback, type OpenInterview } from '@/lib/builder';
import { FeedbackCard } from '@/components/forge/FeedbackCard';
import { formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { RequireRole } from '@/components/forge/RequireRole';
import { Container, Eyebrow, PageTitle } from '@/components/forge/bits';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/forge/states';

type App = {
  challengeId: string;
  title: string;
  company: string;
  deadline: string | null;
  status: Enums<'submission_status'> | 'registered';
  at: string;
  /** an interview the builder can start or continue */
  interview: OpenInterview | null;
  /** released after the role closes */
  feedback: MyFeedback | null;
};

function Applications() {
  const router = useRouter();
  const { session } = useAuth();
  const { state: builder } = useBuilder();
  const uid = session?.user.id;
  const [apps, setApps] = useState<{ status: 'loading' | 'error' | 'ready'; data: App[] }>({ status: 'loading', data: [] });

  const load = useCallback(async () => {
    if (!uid) return;
    setApps({ status: 'loading', data: [] });
    const sb = supabase();
    const [regs, subs, ivs, fb] = await Promise.all([
      sb.from('registrations').select('challenge_id, created_at').eq('builder_id', uid),
      sb.from('submissions').select('challenge_id, status, created_at').eq('builder_id', uid),
      sb.rpc('my_interviews'),
      sb.rpc('my_feedback'),
    ]);
    if (regs.error || subs.error) return setApps({ status: 'error', data: [] });
    const ids = [...new Set([...(regs.data ?? []), ...(subs.data ?? [])].map((r) => r.challenge_id))];
    const details = await Promise.all(ids.map((id) => sb.rpc('public_challenge', { p_id: id })));
    const list: App[] = ids.map((id, i) => {
      const d = (details[i].data as Array<{ title: string; company_name: string; deadline: string | null }> | null)?.[0];
      const sub = subs.data?.find((s) => s.challenge_id === id);
      const reg = regs.data?.find((r) => r.challenge_id === id);
      return {
        challengeId: id,
        title: d?.title ?? 'Challenge',
        company: d?.company_name ?? '',
        deadline: d?.deadline ?? null,
        status: sub?.status ?? 'registered',
        at: sub?.created_at ?? reg?.created_at ?? '',
        interview: openInterview(ivs.data, id),
        feedback: ((fb.data ?? []) as MyFeedback[]).find((f) => f.challenge_id === id) ?? null,
      };
    });
    list.sort((a, b) => b.at.localeCompare(a.at));
    setApps({ status: 'ready', data: list });
  }, [uid]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);
  useEffect(() => {
    if (builder.status === 'ready' && !builder.data) router.replace('/builder/onboarding');
  }, [builder, router]);

  if (builder.status === 'loading' || (builder.status === 'ready' && !builder.data)) return <PageSkeleton cards={2} />;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <Eyebrow>My applications</Eyebrow>
          <PageTitle>Your work, judged fairly.</PageTitle>
        </div>
        <Button asChild variant="secondary" size="sm">
          <Link href="/builder/onboarding">
            <Pencil aria-hidden="true" /> Edit profile
          </Link>
        </Button>
      </div>

      {apps.status === 'loading' && <PageSkeleton cards={2} />}
      {apps.status === 'error' && <ErrorState title="Could not load your applications" onRetry={load} />}
      {apps.status === 'ready' && apps.data.length === 0 && (
        <EmptyState
          title="No challenges yet"
          body="Pick a live challenge, build it in a public GitHub repo, and submit before the deadline."
          action={
            <Button asChild variant="ember">
              <Link href="/challenges">See live challenges</Link>
            </Button>
          }
        />
      )}
      {apps.status === 'ready' && apps.data.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-4 p-0">
          {apps.data.map((a, i) => {
            const st = builderStatus(a.status);
            return (
              <motion.li key={a.challengeId} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: Math.min(i * 0.05, 0.2) }}>
                <Link href={a.interview ? `/interview?id=${a.interview.id}` : `/challenge?id=${a.challengeId}`} className="lift flex flex-col gap-3 rounded-card border-2 border-line bg-card p-5 no-underline [--sh:4px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[12px] font-bold uppercase tracking-[0.04em] text-ember-ink">{a.company}</span>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                  <h2 className="m-0 font-display text-[20px] font-extrabold leading-tight tracking-[-0.02em]">{a.title}</h2>
                  <p className="m-0 text-[15px] leading-[1.5] text-body">{a.feedback ? 'This role is closed. Thank you for building. Your feedback is below.' : st.body}</p>
                  <div className="flex items-center justify-between gap-3 border-t-2 border-hairline pt-3 text-[14px]">
                    <span className="text-muted">{a.deadline ? `Closes ${formatDate(a.deadline)}` : ''}</span>
                    <span className={a.interview ? 'inline-flex items-center gap-1 rounded-card border-2 border-line bg-ember px-3 py-1.5 text-coal font-bold' : 'inline-flex items-center gap-1 font-bold'}>
                      {a.interview ? (a.interview.status === 'in_progress' ? 'Continue interview' : 'Start your interview') : 'Open'}{' '}
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </span>
                  </div>
                </Link>
                {a.feedback && (
                  <div className="mt-3">
                    <FeedbackCard feedback={a.feedback} />
                  </div>
                )}
              </motion.li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default function BuilderHome() {
  return (
    <RequireRole roles={['builder']}>
      <Container className="py-8 sm:py-10">
        <Applications />
      </Container>
    </RequireRole>
  );
}
