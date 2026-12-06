'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Bell,
  CalendarCheck,
  IndianRupee,
  LogOut,
  UserPlus,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/components/ui';
import BrandFooter from '@/components/BrandFooter';
import { fetcher } from '@/lib/fetcher';
import { applyCrmTheme, isCrmThemeId } from '@/lib/crm-themes';

const TILES: Array<{ href: string; label: string; icon: LucideIcon }> = [
  { href: '/today', label: 'Today', icon: CalendarCheck },
  { href: '/new-lead', label: 'New Lead', icon: UserPlus },
  { href: '/my-leads', label: 'Leads', icon: UsersRound },
  { href: '/new-payment', label: 'Money', icon: IndianRupee },
];

type Me = { user: { id: string; name: string; email: string; role: string }; theme: string };

export default function EasyShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [unread, setUnread] = useState(0);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    fetcher<Me>('/api/auth/me')
      .then((m) => {
        setMe(m);
        if (isCrmThemeId(m.theme)) applyCrmTheme(m.theme);
        if (m.user.role !== 'TEAM_LEADER') router.replace('/');
      })
      .catch(() => router.replace('/login'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const tick = () =>
      fetcher<{ total: number }>('/api/notifications?unread=true&pageSize=1')
        .then((d) => setUnread(d.total))
        .catch(() => {});
    tick();
    const t = setInterval(tick, 30000);
    // Refresh immediately after the notifications page marks items read.
    const onUpdated = () => tick();
    window.addEventListener('notifications:updated', onUpdated);
    return () => {
      clearInterval(t);
      window.removeEventListener('notifications:updated', onUpdated);
    };
  }, []);

  const signOut = async () => {
    setSigningOut(true);
    try {
      await fetcher('/api/auth/logout', { method: 'POST' });
    } catch {
      /* cookie is gone either way */
    }
    router.replace('/login');
    router.refresh();
  };

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-outline-variant bg-surface px-4 py-3">
        <Link href="/home" className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-primary-800">
          <Image
            src="/vision_vistara_logo.png"
            alt="Vision Vistara"
            width={221}
            height={76}
            unoptimized
            className="absolute left-0 top-0 h-14 w-auto max-w-none"
          />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-headline-sm text-ink">Hi, {me?.user?.name ?? '…'}</p>
          <p className="text-label-sm uppercase text-ink-muted">SalesPoint</p>
        </div>
        <Link href="/notifications" className="btn-ghost relative !p-2" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
          <Bell size={20} />
          {unread > 0 && (
            <span className="absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-full bg-danger px-1.5 py-0.5 text-[10px] font-semibold text-white">
              {unread}
            </span>
          )}
        </Link>
        <button onClick={signOut} disabled={signingOut} className="btn-ghost !p-2" aria-label="Sign out">
          <LogOut size={20} />
        </button>
      </header>

      <main className="flex-1 px-4 pb-28 pt-2">
        {children}
        <BrandFooter className="mt-8 border-t border-outline-variant/50 py-3" />
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-outline-variant bg-surface px-2 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-2">
        <ul className="grid grid-cols-4 gap-1">
          {TILES.map((t) => {
            const active = pathname === t.href || pathname.startsWith(t.href + '/');
            const Icon = t.icon;
            return (
              <li key={t.href}>
                <Link
                  href={t.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-label-sm font-semibold transition-colors',
                    active ? 'bg-primary-100 text-primary-600' : 'border border-transparent text-ink-muted hover:bg-surface-muted hover:text-ink',
                  )}
                >
                  <Icon size={22} />
                  <span className="truncate">{t.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
