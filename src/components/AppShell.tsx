'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  Building2,
  CalendarCheck,
  CalendarDays,
  Inbox,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  Menu,
  Plug,
  ReceiptIndianRupee,
  Search,
  Settings,
  Target,
  UserRound,
  UsersRound,
  Wallet,
  ChevronLeft,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/components/ui';
import AssistantPanel from '@/components/AssistantPanel';
import BrandFooter from '@/components/BrandFooter';
import { fetcher } from '@/lib/fetcher';
import { applyCrmTheme, isCrmThemeId } from '@/lib/crm-themes';

const NAV: Array<{ section: string; items: Array<{ href: string; label: string; icon: LucideIcon }> }> = [
  {
    section: 'Workspace',
    items: [
      { href: '/', label: 'Dashboard', icon: LayoutDashboard },
      { href: '/leads', label: 'Leads', icon: UsersRound },
      { href: '/followups', label: 'Follow-ups', icon: CalendarCheck },
      { href: '/meetings', label: 'Meetings', icon: CalendarDays },
      { href: '/customers', label: 'Customers', icon: UserRound },
      { href: '/bookings', label: 'Bookings', icon: Building2 },
      { href: '/my-whatsapp', label: 'My WhatsApp', icon: MessageCircle },
    ],
  },
  {
    section: 'Inventory & Payments',
    items: [
      { href: '/projects', label: 'Projects & Units', icon: Building2 },
      { href: '/commissions', label: 'Commissions', icon: Wallet },
      { href: '/payouts', label: 'Payouts', icon: Wallet },
    ],
  },
  {
    section: 'Sales Performance',
    items: [
      { href: '/targets', label: 'Targets & Forecast', icon: Target },
      { href: '/collections', label: 'Collections', icon: ReceiptIndianRupee },
    ],
  },
  {
    section: 'Operations',
    items: [
      { href: '/reports', label: 'Reports', icon: BarChart3 },
      { href: '/search', label: 'Search', icon: Search },
      { href: '/team', label: 'Team', icon: UsersRound },
      { href: '/incoming', label: 'Incoming receipts', icon: Inbox },
      { href: '/settings', label: 'Settings', icon: Settings },
      { href: '/integrations', label: 'Integrations', icon: Plug },
    ],
  },
];

type Me = {
  user: { id: string; name: string; email: string; role: string; title?: string | null };
  theme: string;
};

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [unread, setUnread] = useState(0);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    fetcher<Me>('/api/auth/me')
      .then((m) => {
        setMe(m);
        if (isCrmThemeId(m.theme)) applyCrmTheme(m.theme);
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
    const onUpdated = () => tick();
    window.addEventListener('notifications:updated', onUpdated);
    return () => {
      clearInterval(t);
      window.removeEventListener('notifications:updated', onUpdated);
    };
  }, []);

  const role = me?.user?.role?.replace(/_/g, ' ') ?? '';

  const signOut = async () => {
    setSigningOut(true);
    try {
      await fetcher('/api/auth/logout', { method: 'POST' });
    } catch {}
    router.replace('/login');
    router.refresh();
  };

  const initials = (me?.user?.name ?? '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  return (
    <div className="flex min-h-screen bg-surface">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-30 bg-black/40 backdrop-blur-sm lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex flex-col border-r border-outline-variant bg-surface transition-all duration-300 lg:relative lg:mr-0 lg:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
          sidebarCollapsed ? 'w-[72px]' : 'w-[260px]',
        )}
      >
        {/* Brand */}
        <div className="flex items-center gap-2 px-4 py-6 border-b border-outline-variant/50">
          <div className={cn('relative shrink-0 overflow-hidden rounded-xl bg-primary-800', sidebarCollapsed ? 'h-10 w-10' : 'h-14 w-32 p-2')}>
            <Image
              src="/vision_vistara_logo.png"
              alt="Vision Vistara"
              width={221}
              height={76}
              unoptimized
              className={cn(
                'max-w-none object-contain',
                sidebarCollapsed ? 'absolute left-0 top-0 h-10 w-auto' : 'h-auto w-28',
              )}
            />
          </div>
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold leading-tight text-ink">SalesPoint</p>
              <p className="mt-0.5 text-[10px] uppercase tracking-wider text-ink-muted">Real Estate CRM</p>
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
          {NAV.map((group) => (
            <div key={group.section} className="mb-2">
              <p className="px-3 section-label">{group.section}</p>
              <ul className="space-y-1">
                {group.items.map((item) => {
                  const active = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href + '/'));
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => { setSidebarOpen(false); if (sidebarCollapsed) setSidebarCollapsed(false); }}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'flex items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-sm font-medium transition-all duration-200',
                          active
                            ? '!border-transparent bg-primary-100 text-primary-600 shadow-[inset_3px_0_0_0_var(--primary)]'
                            : 'text-ink-muted hover:bg-surface-muted hover:text-ink hover:border-transparent',
                        )}
                      >
                        <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', active ? 'bg-primary/10 text-primary-600' : 'text-ink-muted')}>
                          <Icon size={18} />
                        </span>
                        {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                        {item.href === '/followups' && unread > 0 && (
                          <span className="ml-auto flex min-w-[18px] items-center justify-center rounded-sm bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            {unread}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* User profile + collapse toggle */}
        <div className="px-4 pb-6 border-t border-outline-variant/50">
          <button
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="btn-ghost w-full !border-outline-variant !py-2 text-xs font-medium"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? (
              <ChevronLeft size={16} className="mr-2" />
            ) : null}
            {sidebarCollapsed ? 'Expand' : 'Collapse'}
          </button>
          <div className="mt-4 flex items-center gap-3 rounded-xl border border-outline-variant bg-surface-low p-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-white">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-ink">{me?.user?.name ?? 'Loading…'}</p>
              <p className="truncate text-[10px] uppercase tracking-wider text-ink-muted">{role || '—'}</p>
            </div>
            <button onClick={signOut} disabled={signingOut} className="ml-2 btn-ghost !p-1.5" aria-label="Sign out">
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-outline-variant/50 bg-surface/95 px-4 py-3 backdrop-blur-md">
          <button
            className="btn-ghost !p-2 lg:hidden"
            onClick={() => setSidebarOpen((o) => !o)}
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>

          <Link
            href="/search"
            className="flex min-w-0 max-w-xs flex-1 items-center gap-3 rounded-xl border border-outline-variant bg-surface-low px-3.5 py-2 text-sm text-outline transition-colors hover:border-primary focus:border-primary focus:outline-none"
          >
            <Search size={18} className="shrink-0" />
            <span className="truncate">Search leads, customers, units…</span>
          </Link>

          <span className="mx-4 h-4 w-px bg-outline-variant" />

          <Link href="/notifications" className="btn-ghost relative !p-2" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
            <Bell size={20} />
            {unread > 0 && (
              <span className="absolute -right-1 -top-1 flex min-w-[18px] items-center justify-center rounded-sm border border-error bg-error-container px-1 text-[10px] font-semibold text-error">
                {unread}
              </span>
            )}
          </Link>
          <Link href="/settings" className="btn-ghost !p-2" aria-label="Settings">
            <Settings size={20} />
          </Link>
        </header>

        <main className="flex-1 overflow-y-auto px-4 pb-8 lg:px-6">
          {children}
          <BrandFooter className="mt-8 border-t border-outline-variant/50 py-3" />
        </main>

        <AssistantPanel />
      </div>
    </div>
  );
}
