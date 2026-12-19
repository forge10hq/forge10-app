'use client';
import { RequireRole } from '@/components/forge/RequireRole';
import { Container, Eyebrow, PageTitle } from '@/components/forge/bits';
import { EmptyState } from '@/components/forge/states';

export default function BuilderHome() {
  return (
    <RequireRole roles={['builder', 'admin']}>
      <Container className="flex flex-col gap-6 py-10">
        <div className="flex flex-col gap-2">
          <Eyebrow>My applications</Eyebrow>
          <PageTitle>Your work, judged fairly.</PageTitle>
        </div>
        <EmptyState
          title="Challenges open soon"
          body="The challenge board and submissions are being built right now. You will be able to pick a challenge, submit your repo and track your status here."
        />
      </Container>
    </RequireRole>
  );
}
