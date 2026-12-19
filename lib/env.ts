/** Public, build-time config. Only NEXT_PUBLIC_* values are allowed here. */
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
  aiTier: (process.env.NEXT_PUBLIC_AI_TIER === 'paid' ? 'paid' : 'free') as 'free' | 'paid',
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? '',
  // Marketing site; switch when the real domain is live (website: src/content.ts siteUrl).
  websiteUrl: 'https://forge10.forge10hq.workers.dev',
};

export const isLocalSupabase = /127\.0\.0\.1|localhost/.test(env.supabaseUrl);
