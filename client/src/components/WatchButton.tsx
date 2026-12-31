import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from './ui/Toast';

export function useWatchIds() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['watchlist', 'ids', user?.id],
    queryFn: () => api<{ ids: string[] }>('/me/watchlist/ids'),
    enabled: Boolean(user),
    select: (d) => new Set(d.ids),
    staleTime: 60_000,
  });
}

export function WatchButton({ auctionId, title, variant = 'overlay', className }: { auctionId: string; title: string; variant?: 'overlay' | 'inline'; className?: string }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: ids } = useWatchIds();
  const watching = ids?.has(auctionId) ?? false;

  const m = useMutation({
    mutationFn: (next: boolean) => api(`/auctions/${auctionId}/watch`, { method: next ? 'POST' : 'DELETE' }),
    onMutate: async (next) => {
      const key = ['watchlist', 'ids', user?.id];
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<{ ids: string[] }>(key);
      qc.setQueryData<{ ids: string[] }>(key, (d) => ({ ids: next ? [...(d?.ids ?? []), auctionId] : (d?.ids ?? []).filter((i) => i !== auctionId) }));
      return { prev, key };
    },
    onError: (_e, _v, ctx) => {
      if (ctx) qc.setQueryData(ctx.key, ctx.prev);
      toast('Could not update your watchlist', { tone: 'error' });
    },
    onSuccess: (_d, next) => {
      void qc.invalidateQueries({ queryKey: ['watchlist'] });
      void qc.invalidateQueries({ queryKey: ['auction', auctionId] });
      toast(next ? 'Added to your watchlist' : 'Removed from your watchlist', { tone: 'success', durationMs: 2500 });
    },
  });

  const onClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user) {
      navigate(`/login?next=${encodeURIComponent(`/auctions/${auctionId}`)}`);
      return;
    }
    m.mutate(!watching);
  };

  const label = watching ? `Remove "${title}" from watchlist` : `Add "${title}" to watchlist`;
  if (variant === 'inline') {
    return (
      <button
        onClick={onClick}
        aria-pressed={watching}
        aria-label={label}
        className={cn('inline-flex h-10 items-center gap-2 rounded-[10px] border border-line-strong bg-surface px-3.5 text-sm font-medium text-ink hover:bg-sunken', className)}
      >
        <Bookmark className={cn('h-4 w-4', watching && 'fill-brand text-brand')} aria-hidden />
        {watching ? 'Watching' : 'Watch'}
      </button>
    );
  }
  return (
    <button
      onClick={onClick}
      aria-pressed={watching}
      aria-label={label}
      className={cn('grid h-9 w-9 place-items-center rounded-full bg-surface/90 text-ink shadow-card backdrop-blur-sm transition hover:scale-105 hover:bg-surface', className)}
    >
      <Bookmark className={cn('h-4 w-4', watching && 'fill-brand text-brand')} aria-hidden />
    </button>
  );
}
