import { Badge } from '@/components/ui/badge';
import type { Enums } from '@/lib/supabase';

const ROLE: Record<Enums<'role_status'>, { label: string; tone: 'muted' | 'warn' | 'ember' | 'ok' | 'ink' | 'neutral' }> = {
  draft: { label: 'Draft', tone: 'muted' },
  challenge_ready: { label: 'Challenge ready', tone: 'warn' },
  live: { label: 'Live', tone: 'ember' },
  screening: { label: 'Screening', tone: 'neutral' },
  interviewing: { label: 'Interviewing', tone: 'neutral' },
  shortlisted: { label: 'Shortlisted', tone: 'ok' },
  closed: { label: 'Closed', tone: 'ink' },
};

export function RoleStatusChip({ status }: { status: Enums<'role_status'> }) {
  const s = ROLE[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export const ROLE_STEPS: Enums<'role_status'>[] = ['draft', 'challenge_ready', 'live', 'screening', 'interviewing', 'shortlisted'];
export const roleStatusLabel = (s: Enums<'role_status'>) => ROLE[s].label;
