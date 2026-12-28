import type { Metadata } from 'next';
import { DemoShortlist } from './DemoShortlist';

export const metadata: Metadata = {
  title: 'Sample shortlist',
  description: 'See a Forge10 shortlist: ten candidates ranked on real work, with the code and interview quotes behind every score.',
};

export default function DemoPage() {
  return <DemoShortlist />;
}
