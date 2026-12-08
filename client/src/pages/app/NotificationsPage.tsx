import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, HeartHandshake, Inbox, MapPin, QrCode, ShieldCheck, Eye } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import type { NotificationView } from '@/lib/types';
import { useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import { Button, CardSkeleton, EmptyState, ErrorState, timeAgo } from '@/components/ui';

interface NotificationsResponse {
  notifications: NotificationView[];
  unread: number;
}

/** Kinds come from the server's NotificationKind union (notify.ts). */
const KIND_ICONS: Record<string, typeof Bell> = {
  match_found: MapPin,
  claim_submitted: Inbox,
  claim_decided: ShieldCheck,
  verification_requested: ShieldCheck,
  verification_result: ShieldCheck,
  message_received: HeartHandshake,
  handover_created: HeartHandshake,
  handover_confirmed: HeartHandshake,
  report_status: Bell,
  report_expiring: Bell,
  flag_raised: ShieldCheck,
  abuse_resolved: ShieldCheck,
  admin_escalation: ShieldCheck,
  qr_scanned: QrCode,
  reputation_changed: ShieldCheck,
};

export default function NotificationsPage() {
  useTitle('Notifications');
  const toast = useToast();

  const query = useAsync<NotificationsResponse>(
    (signal) => api.get<NotificationsResponse>('/api/v1/notifications', { query: { limit: 50 }, signal }),
    [],
  );

  const [markingAll, setMarkingAll] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);

  const notifications = query.data?.notifications ?? [];
  const unread = query.data?.unread ?? 0;

  function applyRead(ids: string[]) {
    const idSet = new Set(ids);
    const now = new Date().toISOString();
    query.setData((prev) =>
      prev
        ? {
            ...prev,
            notifications: prev.notifications.map((n) =>
              idSet.has(n.id) ? { ...n, readAt: n.readAt ?? now } : n,
            ),
            unread: Math.max(0, prev.unread - ids.length),
          }
        : prev,
    );
  }

  async function markAllRead() {
    setMarkingAll(true);
    try {
      await api.post('/api/v1/notifications/read', {});
      applyRead(notifications.filter((n) => !n.readAt).map((n) => n.id));
      toast.success('All notifications marked as read.');
    } catch (err) {
      toast.error(errorMessage(err));
      query.reload();
    } finally {
      setMarkingAll(false);
    }
  }

  async function markRead(notification: NotificationView) {
    setMarkingId(notification.id);
    try {
      await api.post('/api/v1/notifications/read', { ids: [notification.id] });
      applyRead([notification.id]);
    } catch (err) {
      toast.error(errorMessage(err));
      query.reload();
    } finally {
      setMarkingId(null);
    }
  }

  function renderLink(notification: NotificationView, text: string) {
    if (!notification.link) return text;
    if (notification.link.startsWith('/')) {
      return (
        <Link to={notification.link} className="hover:text-signal-600">
          {text}
        </Link>
      );
    }
    return (
      <a href={notification.link} target="_blank" rel="noreferrer" className="hover:text-signal-600">
        {text}
      </a>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            Notifications
          </h1>
          <p className="mt-1 text-sm text-haze-600">
            {unread > 0 ? `${unread} unread` : 'Everything is read'} · newest first.
          </p>
        </div>
        {unread > 0 ? (
          <Button variant="primary" size="sm" loading={markingAll} onClick={() => void markAllRead()}>
            Mark all read
          </Button>
        ) : null}
      </header>

      {query.loading && !query.data ? (
        <div className="space-y-3">
          <CardSkeleton rows={2} />
          <CardSkeleton rows={2} />
          <CardSkeleton rows={2} />
        </div>
      ) : query.error ? (
        <ErrorState message={query.error} onRetry={query.reload} title="Notifications could not load" />
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={<Bell size={22} />}
          title="No notifications"
          description="Match suggestions, claim decisions, messages and handover confirmations all land here. Nothing is ever sent to you without a real event behind it."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="sm" to="/matches">
                Check matches
              </Button>
              <Button size="sm" to="/claims">
                Open claims
              </Button>
            </div>
          }
        />
      ) : (
        <ul className="divide-y divide-haze-200 overflow-hidden rounded-2xl border border-haze-200 bg-white shadow-card">
          {notifications.map((notification) => {
            const Icon = KIND_ICONS[notification.kind] ?? Eye;
            const isUnread = notification.readAt === null;
            return (
              <li
                key={notification.id}
                className={`flex items-start gap-3 px-4 py-3.5 ${isUnread ? 'bg-signal-50/60' : ''}`}
              >
                <span
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                    isUnread ? 'bg-signal-100 text-signal-700' : 'bg-haze-100 text-haze-500'
                  }`}
                  aria-hidden="true"
                >
                  <Icon size={16} />
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <p className="text-sm font-semibold text-ink-900">
                      {renderLink(notification, notification.title)}
                    </p>
                    {isUnread ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-signal-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-signal-500" aria-hidden="true" />
                        Unread
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-sm leading-relaxed text-haze-600">{notification.body}</p>
                  <p className="mt-1 text-[11px] text-haze-500">
                    {timeAgo(notification.createdAt)} · {notification.kind.replace(/_/g, ' ')}
                  </p>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className="text-[11px] text-haze-500">{timeAgo(notification.createdAt)}</span>
                  {isUnread ? (
                    <Button
                      size="sm"
                      loading={markingId === notification.id}
                      disabled={markingId !== null && markingId !== notification.id}
                      onClick={() => void markRead(notification)}
                    >
                      Mark read
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
