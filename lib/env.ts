/** Public, build-time config. Only NEXT_PUBLIC_* values are allowed here. */
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
  aiTier: (process.env.NEXT_PUBLIC_AI_TIER === 'paid' ? 'paid' : 'free') as 'free' | 'paid',
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? '',
  // Local dev only, while Docker cannot run the edge runtime: e.g. http://127.0.0.1:8789 (scripts/dev-function.sh).
  functionsUrl: process.env.NEXT_PUBLIC_FUNCTIONS_URL ?? '',
  // Marketing site (Worker "forge10-website"). Set NEXT_PUBLIC_WEBSITE_URL when a custom domain is live.
  websiteUrl: process.env.NEXT_PUBLIC_WEBSITE_URL || 'https://forge10-website.forge10hq.workers.dev',
};

export const isLocalSupabase = /127\.0\.0\.1|localhost/.test(env.supabaseUrl);
