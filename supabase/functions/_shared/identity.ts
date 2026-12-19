import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { Identity } from './redact.ts';

/** Everything that identifies a builder, for redaction (never sent to a prompt). */
export async function identityFor(admin: SupabaseClient, builderId: string): Promise<Identity> {
  const { data: b } = await admin
    .from('builders')
    .select('full_name, github_username, phone_optional, college_optional, profiles(email)')
    .eq('id', builderId)
    .maybeSingle();
  return {
    fullName: b?.full_name,
    githubUsername: b?.github_username,
    phone: b?.phone_optional,
    college: b?.college_optional,
    // deno-lint-ignore no-explicit-any
    email: (b as any)?.profiles?.email,
  };
}
