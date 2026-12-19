'use client';
import Link from 'next/link';
import { motion } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import { useAuth, homeFor } from '@/lib/auth';
import { env } from '@/lib/env';
import { Button } from '@/components/ui/button';
import { Container, Eyebrow } from '@/components/forge/bits';
import { Logo } from '@/components/forge/Logo';

const steps = ['Role intake', 'AI challenge', 'Submissions', 'AI screening', 'AI interview', 'Shortlist'];

export default function Home() {
  const { session, profile, loading } = useAuth();

  return (
    <div className="graph-paper min-h-full border-b-2 border-ink">
      <Container className="flex flex-col gap-10 py-14 sm:py-20">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
          className="flex max-w-[760px] flex-col gap-6"
        >
          <div className="logo-hover w-fit">
            <Logo size={64} animated />
          </div>
          <Eyebrow>Forge10 app · pilot</Eyebrow>
          <h1 className="m-0 font-display text-[clamp(40px,6vw,72px)] font-extrabold leading-[0.98] tracking-[-0.035em]">
            Hire on <span className="hl">real work</span>, not resumes.
          </h1>
          <p className="m-0 max-w-[56ch] text-[18px] leading-[1.55] text-body">
            Describe the role and a real problem. Forge10 turns it into a small challenge, screens every
            submission, interviews the best builders about their own code, and hands you a refined shortlist.
          </p>

          <div className="flex flex-wrap gap-4">
            {loading ? (
              <div className="skeleton h-[52px] w-[220px]" />
            ) : session ? (
              <Button asChild size="lg">
                <Link href={homeFor(profile)}>
                  Continue to dashboard <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ember" size="lg">
                  <Link href="/signin?as=company">I&apos;m hiring</Link>
                </Button>
                <Button asChild variant="secondary" size="lg">
                  <Link href="/signin?as=builder">I&apos;m a builder</Link>
                </Button>
              </>
            )}
          </div>
          {!session && !loading && (
            <p className="m-0 text-[15px] text-muted">
              Already have an account?{' '}
              <Link href="/signin" className="font-bold text-ink underline">
                Sign in
              </Link>
            </p>
          )}
        </motion.div>

        <ol
          aria-label="How the pipeline works"
          className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3 lg:grid-cols-6"
        >
          {steps.map((s, i) => (
            <li key={s} className="rounded-card border-2 border-ink bg-card p-4 shadow-hard-3">
              <span className="font-mono text-[12px] font-bold text-ember-ink">{String(i + 1).padStart(2, '0')}</span>
              <p className="m-0 mt-1 font-bold leading-tight">{s}</p>
            </li>
          ))}
        </ol>

        <p className="m-0 text-[15px] text-muted">
          New here?{' '}
          <a href={env.websiteUrl} className="font-bold text-ink underline">
            Read about Forge10 on our website
          </a>
          .
        </p>
      </Container>
    </div>
  );
}
