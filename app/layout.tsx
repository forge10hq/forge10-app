import type { Metadata, Viewport } from 'next';
import { Bricolage_Grotesque, JetBrains_Mono, Space_Grotesk } from 'next/font/google';
import { AuthProvider } from '@/lib/auth';
import { MotionProvider } from '@/components/forge/MotionProvider';
import { PilotBanner } from '@/components/forge/PilotBanner';
import { AppHeader } from '@/components/forge/AppHeader';
import { Toaster } from '@/components/ui/toast';
import { env } from '@/lib/env';
import './globals.css';

// Fonts exactly as on the website.
const bricolage = Bricolage_Grotesque({ subsets: ['latin', 'latin-ext'], axes: ['opsz'], variable: '--font-bricolage', display: 'swap' });
const jetbrains = JetBrains_Mono({ subsets: ['latin', 'latin-ext'], weight: ['500', '700'], variable: '--font-jetbrains', display: 'swap' });
const space = Space_Grotesk({ subsets: ['latin', 'latin-ext'], weight: ['700'], variable: '--font-space', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Forge10 app', template: '%s · Forge10' },
  description: 'Forge10 hiring pipeline: real-work challenges, AI screening and interviews, a refined shortlist.',
  // Keep out of search engines until the founders say otherwise.
  robots: { index: false, follow: false },
  icons: { icon: { url: '/favicon.svg', type: 'image/svg+xml' } },
};

export const viewport: Viewport = { themeColor: '#0a0a0a', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" style={{ colorScheme: 'dark' }} className={`${bricolage.variable} ${jetbrains.variable} ${space.variable}`}>
      <head>{env.supabaseUrl && <link rel="preconnect" href={env.supabaseUrl} crossOrigin="anonymous" />}</head>
      <body className="flex min-h-dvh flex-col">
        <a
          href="#main"
          className="sr-only z-50 rounded-btn border-2 border-line bg-ember px-4 text-coal py-2 font-bold focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
        >
          Skip to content
        </a>
        <MotionProvider>
          <AuthProvider>
            <div className="sticky top-0 z-40">
              <PilotBanner />
              <AppHeader />
            </div>
            <main id="main" className="flex-1">
              {children}
            </main>
            <Toaster />
          </AuthProvider>
        </MotionProvider>
      </body>
    </html>
  );
}
