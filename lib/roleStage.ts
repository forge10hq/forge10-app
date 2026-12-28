import type { Enums } from './supabase';

type Status = Enums<'role_status'>;
export type StageCounts = { screened: number; invited: number };

export const ROLE_STEPS: Status[] = ['draft', 'challenge_ready', 'live', 'screening', 'interviewing', 'shortlisted', 'closed'];

/**
 * The step to show on the status timeline. roles.status stays 'live' while Forge10 screens and interviews, because
 * 'live' is also what keeps the challenge open for submissions, so those two steps come from the funnel counts.
 */
export function roleStage(status: Status, counts?: StageCounts): Status {
  if (status !== 'live' && status !== 'screening') return status;
  if (counts && counts.invited > 0) return 'interviewing';
  if (counts && counts.screened > 0) return 'screening';
  return status;
}
