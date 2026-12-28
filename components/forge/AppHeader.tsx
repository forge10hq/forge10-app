'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { LogOut } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { Logo, Wordmark } from './Logo';

type NavLink = { href: string; label: string };

function linksFor(role: string | undefined): NavLink[] {
  if (role === 'company') return [{ href: '/company', label: 'Roles' }, { href: '/company/new-role', label: 'New role' }];
  if (role === 'admin')
    return [
      { href: '/admin', label: 'Admin' },
      { href: '/admin/prompts', label: 'Prompts' },
      { href: '/challenges', label: 'Challenges' },
      { href: '/company', label: 'Company view' },
    ];
  if (role === 'builder') return [{ href: '/challenges', label: 'Challenges' }, { href: '/builder', label: 'My applications' }];
  return [{ href: '/challenges', label: 'Challenges' }];
}

export function AppHeader() {
  const { session, profile, signOut } = useAuth();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const links = linksFor(profile?.role);
  const isActive = (href: string) => pathname === href;

  return (
    <header className="relative border-b-2 border-line bg-paper">
      <nav aria-label="Main" className="mx-auto flex max-w-[1200px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link href="/" className="logo-hover flex items-center gap-2 no-underline" aria-label="Forge10 app home">
          <Logo size={34} />
          <Wordmark />
        </Link>

        {session && (
          <>
            <div className="hidden items-center gap-5 font-mono text-[13px] font-bold uppercase tracking-[0.04em] md:flex">
              {links.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  aria-current={isActive(l.href) ? 'page' : undefined}
                  className={cn('no-underline hover:underline', isActive(l.href) && 'hl')}
                >
                  {l.label}
                </Link>
              ))}
              <span className="max-w-[200px] truncate font-medium normal-case tracking-normal text-muted" title={session.user.email}>
                {session.user.email}
              </span>
              <button
                type="button"
                onClick={signOut}
                className="nb inline-flex min-h-9 items-center gap-2 rounded-btn border-2 border-line bg-card px-3 [--sh:3px]"
              >
                <LogOut className="size-4" aria-hidden="true" />
                Sign out
              </button>
            </div>
            <button
              type="button"
              className="nb min-h-11 rounded-btn border-2 border-line bg-card px-[14px] font-mono text-[13px] font-bold uppercase tracking-[0.04em] [--sh:3px] md:hidden"
              aria-expanded={open}
              aria-controls="app-mobile-menu"
              onClick={() => setOpen((o) => !o)}
            >
              {open ? 'Close [–]' : 'Menu [+]'}
            </button>
          </>
        )}
      </nav>

      <AnimatePresence>
        {open && session && (
          <motion.div
            id="app-mobile-menu"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className="absolute inset-x-0 top-full border-b-2 border-line bg-paper md:hidden"
          >
            <div className="flex flex-col px-4 pb-5 pt-1 font-mono text-[15px] font-bold uppercase tracking-[0.04em]">
              {links.map((l) => (
                <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="border-b-2 border-line py-4 no-underline">
                  {l.label}
                </Link>
              ))}
              <p className="m-0 truncate py-4 font-medium normal-case tracking-normal text-muted">{session.user.email}</p>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  signOut();
                }}
                className="nb self-start rounded-btn border-2 border-line bg-card px-4 py-3 uppercase [--sh:3px]"
              >
                Sign out
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
