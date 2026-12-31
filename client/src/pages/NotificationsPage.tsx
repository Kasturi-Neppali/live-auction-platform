import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { Link } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { PageContainer, PageHeader } from '@/components/Layout';
import { notificationsKey, useMarkAllRead } from '@/components/Notifications';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateTime, timeAgo } from '@/lib/format';
import { useDocumentTitle } from '@/lib/hooks';
import type { AppNotification } from '@/lib/types';

type Page = { items: AppNotification[]; unreadCount: number; hasMore: boolean };

export default function NotificationsPage() {
  useDocumentTitle('Notifications');
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useInfiniteQuery({
    queryKey: [...notificationsKey(user?.id), 'all'],
    queryFn: ({ pageParam }) => api<Page>(`/notifications?limit=20${pageParam ? `&before=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: '' as string,
    getNextPageParam: (last) => (last.hasMore ? last.items[last.items.length - 1]?.createdAt : undefined),
  });
  const markAll = useMarkAllRead();
  const markOne = useMutation({
    mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: notificationsKey(user?.id) }),
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const unread = q.data?.pages[0]?.unreadCount ?? 0;

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader
        eyebrow="Inbox"
        title="Notifications"
        description="Outbid alerts, closing reminders, wins, sales and payments."
        actions={unread > 0 && <Button variant="outline" onClick={() => markAll.mutate()} loading={markAll.isPending} leftIcon={<CheckCheck className="h-4 w-4" aria-hidden />}>Mark all read</Button>}
      />
      {q.isPending ? (
        <div className="space-y-2">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}</div>
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={<Bell className="h-5 w-5" />} title="No notifications yet" body="We'll let you know when you're outbid, when watched lots are closing and when you win." />
      ) : (
        <>
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {items.map((n) => (
              <li key={n.id} className={cn('flex gap-4 px-4 py-4 sm:px-5', !n.read && 'bg-brand-soft/30')}>
                <span className={cn('mt-2 h-2 w-2 shrink-0 rounded-full', n.read ? 'bg-line-strong' : n.type === 'outbid' || n.type === 'ending_soon' ? 'bg-urgent-fill' : 'bg-brand')} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{n.title}{!n.read && <span className="sr-only"> (unread)</span>}</p>
                  <p className="mt-0.5 text-sm text-ink-muted">{n.body}</p>
                  <p className="mt-1.5 text-xs text-ink-subtle" title={formatDateTime(n.createdAt)}>{timeAgo(n.createdAt)}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  {n.auctionId && (
                    <Link to={n.type === 'won' ? `/checkout/${n.auctionId}` : `/auctions/${n.auctionId}`} onClick={() => !n.read && markOne.mutate(n.id)} className="text-sm font-medium text-brand-text hover:underline">
                      {n.type === 'won' ? 'Pay now' : 'View lot'}
                    </Link>
                  )}
                  {!n.read && <button className="text-xs text-ink-subtle hover:text-ink" onClick={() => markOne.mutate(n.id)}>Mark read</button>}
                </div>
              </li>
            ))}
          </ul>
          {q.hasNextPage && (
            <div className="mt-6 text-center">
              <Button variant="outline" onClick={() => void q.fetchNextPage()} loading={q.isFetchingNextPage}>Load older</Button>
            </div>
          )}
        </>
      )}
    </PageContainer>
  );
}
