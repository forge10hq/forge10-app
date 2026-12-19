import Link from 'next/link';
import { Container } from '@/components/forge/bits';
import { EmptyState } from '@/components/forge/states';

export default function NotFound() {
  return (
    <Container className="py-16">
      <EmptyState
        as="h1"
        title="Page not found"
        body="This page does not exist, or the link is old."
        action={
          <Link href="/" className="font-bold underline">
            Back to the start
          </Link>
        }
      />
    </Container>
  );
}
