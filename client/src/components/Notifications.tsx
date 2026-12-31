import * as DM from '@radix-ui/react-dropdown-menu';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { timeAgo } from '@/lib/format';
import { getSocket } from '@/lib/socket';
import type { AppNotification } from '@/lib/types';
import { toast } from './ui/Toast';

export const notificationsKey = (userId?: string) => ['notifications', userId];

export function useNotifications(limit = 20) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...notificationsKey(user?.id), limit],
    queryFn: () => api<{ items: AppNotification[]; unreadCount: number; hasMore: boolean }>(`/notifications?limit=${limit}`),
    enabled: Boolean(user),
  });
}

/** Mounted once: pushes server notifications into the cache and shows a toast. */
export function useLiveNotifications() {
  const { user } = useAuth();
  const qc = useQueryClient();
  useEffect(() => {
    if (!user) return;
    const s = getSocket();
    const onNew = (n: AppNotification) => {
      void qc.invalidateQueries({ queryKey: notificationsKey(user.id) });
      if (['won', 'sold', 'payment_received', 'payment_confirmed'].includes(n.type)) {
        void qc.invalidateQueries({ queryKey: ['me'] });
      }
      toast(n.title, { body: n.body, tone: n.type === 'outbid' || n.type === 'ending_soon' ? 'urgent' : n.type === 'auction_cancelled' ? 'error' : 'success' });
    };
    s.on('notification:new', onNew);
    return () => {
      s.off('notification:new', onNew);
    };
  }, [user, qc]);
}

export function useMarkAllRead() {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: notificationsKey(user?.id) }),
  });
}

export function NotificationBell() {
  const { data } = useNotifications(8);
  const markAll = useMarkAllRead();
  const navigate = useNavigate();
  const unread = data?.unreadCount ?? 0;
  return (
    <DM.Root>
      <DM.Trigger
        className="relative grid h-10 w-10 place-items-center rounded-[10px] text-ink-muted hover:bg-sunken hover:text-ink"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
      >
        <Bell className="h-[18px] w-[18px]" aria-hidden />
        {unread > 0 && (
          <span className="tabular absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-urgent-fill px-1 text-[10px] font-bold text-[#1f1300]">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={8} className="z-50 w-[min(360px,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-line bg-surface shadow-lift">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
            {unread > 0 && (
              <button className="text-xs font-medium text-brand-text hover:underline" onClick={() => markAll.mutate()}>
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {data && data.items.length === 0 && (
              <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-sm text-ink-muted">
                <BellOff className="h-5 w-5" aria-hidden />
                You're all caught up.
              </div>
            )}
            {data?.items.map((n) => (
              <DM.Item
                key={n.id}
                onSelect={() => n.auctionId && navigate(n.type === 'won' ? `/checkout/${n.auctionId}` : `/auctions/${n.auctionId}`)}
                className="flex cursor-pointer gap-3 border-b border-line px-4 py-3 outline-none last:border-0 data-[highlighted]:bg-sunken"
              >
                <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : n.type === 'outbid' ? 'bg-urgent-fill' : 'bg-brand')} aria-hidden />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink">{n.title}</p>
                  <p className="line-clamp-2 text-[13px] text-ink-muted">{n.body}</p>
                  <p className="mt-1 text-xs text-ink-subtle">{timeAgo(n.createdAt)}</p>
                </div>
              </DM.Item>
            ))}
          </div>
          <DM.Item asChild>
            <Link to="/notifications" className="block border-t border-line px-4 py-2.5 text-center text-sm font-medium text-brand-text outline-none data-[highlighted]:bg-sunken">
              View all notifications
            </Link>
          </DM.Item>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}
