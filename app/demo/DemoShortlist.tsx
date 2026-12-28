'use client';
import Link from 'next/link';
import { DEMO_CANDIDATES, DEMO_ROLE } from '@/lib/demo/shortlist';
import { Button } from '@/components/ui/button';
import { Container } from '@/components/forge/bits';
import { ShortlistReport } from '@/components/forge/ShortlistReport';
import { localRoom } from '@/components/shortlist/decisions';

const byId = Object.fromEntries(DEMO_CANDIDATES.map((c) => [c.entry.submission_id, c]));
const room = localRoom('forge10-demo-room', Object.fromEntries(DEMO_CANDIDATES.map((c) => [c.entry.submission_id, c.email])));
const shortlist = {
  funnel: DEMO_ROLE.funnel,
  ranking: DEMO_CANDIDATES.map((c) => c.entry),
  generated_at: DEMO_ROLE.generated_at,
  published: true,
  published_at: DEMO_ROLE.published_at,
};

export function DemoShortlist() {
  return (
    <Container className="flex flex-col gap-8 py-8 sm:py-12">
      <h1 className="sr-only">Sample Forge10 shortlist</h1>
      <p className="m-0 w-fit rounded-btn border-2 border-line px-3 py-2 text-[14px] text-body">
        <strong className="text-ink">Sample data.</strong> The company and the people are fictional. The report is what a real one looks like. Click any score.
      </p>
      <ShortlistReport roleTitle={DEMO_ROLE.title} companyName={DEMO_ROLE.company} challenge={DEMO_ROLE.challenge} shortlist={shortlist} room={room} proofs={byId} />
      <section className="flex flex-col items-start gap-4 border-t-2 border-line pt-8">
        <h2 className="m-0 font-display text-[28px] font-extrabold tracking-[-0.02em]">Get one of these for your role</h2>
        <Button asChild variant="ember" size="lg">
          <Link href="/signin?as=company">I’m hiring</Link>
        </Button>
      </section>
    </Container>
  );
}
