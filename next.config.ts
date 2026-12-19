import type { NextConfig } from 'next';

// Static export: no server at runtime. Dynamic data comes from Supabase in the browser.
const nextConfig: NextConfig = {
  output: 'export',
  images: { unoptimized: true },
  trailingSlash: false,
  turbopack: { root: __dirname },
  outputFileTracingRoot: __dirname,
};

export default nextConfig;
