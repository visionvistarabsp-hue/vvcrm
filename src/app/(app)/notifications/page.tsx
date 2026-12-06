'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useApi } from '@/lib/useApi';
import { ApiErrorView, fetcher } from '@/lib/fetcher';
import { EmptyState, PageHeader, Spinner } from '@/components/ui';

type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  entityType: string | null;
  entityId: string | null;
  readAt: string | null;
  meta?: Record<string, unknown> | null;
  createdAt: string;
};

/** Resolve the in-app destination for a notification. */
function notificationHref(n: NotificationItem): string {
  const url = n.meta?.url;
  if (typeof url === 'string' && url.startsWith('/')) return url;
  switch (n.entityType) {
    case 'lead':
      return n.entityId ? `/leads/${n.entityId}` : '/leads';
    case 'customer':
      return n.entityId ? `/customers/${n.entityId}` : '/customers';
    case 'meeting':
      return '/meetings';
    case 'followup':
      return '/followups';
    case 'booking':
      return n.entityId ? `/bookings/${n.entityId}` : '/bookings';
    default:
      return '/followups';
  }
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Tell the app shell (bell badge) to refresh its unread count immediately. */
function notifyShellUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('notifications:updated'));
  }
}

export default function NotificationsPage() {
  const { data, error, loading, reload } = useApi<{ items: NotificationItem[]; total: number }>(
    '/api/notifications?pageSize=30',
    { deps: [] },
  );
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const markRead = async (id: string) => {
    setActionError(null);
    try {
      await fetcher('/api/notifications/read', { method: 'POST', body: JSON.stringify({ id }) });
      notifyShellUpdated();
      reload();
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const markAllRead = async () => {
    setSaving(true);
    setActionError(null);
    try {
      await fetcher('/api/notifications/read', { method: 'POST', body: JSON.stringify({ all: true }) });
      notifyShellUpdated();
      reload();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const items = data?.items ?? [];
  const hasUnread = items.some((n) => !n.readAt);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Notifications"
        subtitle="Updates from your team and the CRM"
        action={
          hasUnread ? (
            <button type="button" className="btn-secondary" onClick={markAllRead} disabled={saving}>
              {saving ? 'Marking…' : 'Mark all read'}
            </button>
          ) : undefined
        }
      />

      {loading && !data && (
        <div className="flex justify-center p-10">
          <Spinner />
        </div>
      )}
      <ApiErrorView error={error} onRetry={reload} />
      {actionError && (
        <p role="alert" className="mb-3 rounded-xl bg-rose-100 px-4 py-3 text-sm font-medium text-rose-800 shadow-clay-inset-sm">
          {actionError}
        </p>
      )}

      {data && items.length === 0 && <EmptyState title="No notifications" subtitle="You're all caught up." />}

      {items.length > 0 && (
        <div className="card divide-y divide-clay">
          {items.map((n) => {
            const unread = !n.readAt;
            return (
              <Link
                key={n.id}
                href={notificationHref(n)}
                onClick={() => markRead(n.id)}
                className={`flex items-start gap-3 p-4 transition hover:bg-clay-deep ${unread ? 'bg-primary-50/40' : ''}`}
              >
                <span
                  className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${unread ? 'bg-rose-500' : 'bg-transparent'}`}
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className={`truncate text-sm ${unread ? 'font-bold text-ink' : 'font-medium text-ink-muted'}`}>
                      {n.title}
                    </p>
                    <span className="shrink-0 text-[11px] text-ink-faint">{formatWhen(n.createdAt)}</span>
                  </div>
                  {n.body && <p className="mt-0.5 text-sm text-ink-muted">{n.body}</p>}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}