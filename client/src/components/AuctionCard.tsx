import { Gavel } from 'lucide-react';
import { Link } from 'react-router';
import { formatINR } from '@/lib/money';
import { CONDITION_LABEL, type AuctionCard as Card } from '@/lib/types';
import { cn } from '@/lib/cn';
import { formatDateTime, plural } from '@/lib/format';
import { useServerNow } from '@/lib/hooks';
import { AuctionImage } from './AuctionImage';
import { Countdown } from './Countdown';
import { StatusBadge } from './StatusBadge';
import { Skeleton } from './ui/Skeleton';
import { WatchButton } from './WatchButton';

export function AuctionCard({ a, priority }: { a: Card; priority?: boolean }) {
  const now = useServerNow();
  const live = a.status === 'live';
  const endingSoon = live && new Date(a.endTime).getTime() - now < 60 * 60_000;
  const closed = ['ended', 'sold', 'unsold', 'cancelled'].includes(a.status);
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-card transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-lift">
      <div className="relative aspect-[4/3] overflow-hidden">
        <AuctionImage src={a.image} alt={a.title} eager={priority} className="h-full w-full transition-transform duration-500 group-hover:scale-[1.03]" />
        <div className="absolute left-3 top-3 flex gap-1.5">
          <StatusBadge status={a.status} className="bg-surface/95 shadow-card backdrop-blur-sm" />
          {a.extensionCount > 0 && live && <span className="rounded-full bg-urgent-soft px-2 py-0.5 text-xs font-medium text-urgent">Extended</span>}
        </div>
        <WatchButton auctionId={a.id} title={a.title} className="absolute right-3 top-3 z-10" />
      </div>
      <div className="flex flex-1 flex-col p-4">
        <p className="eyebrow">
          {a.category?.name ?? 'Lot'} · {CONDITION_LABEL[a.condition]}
        </p>
        <h3 className="mt-1.5 line-clamp-2 font-sans text-[15px] font-semibold leading-snug tracking-normal text-ink">
          <Link to={`/auctions/${a.id}`} className="after:absolute after:inset-0 focus-visible:outline-none">
            {a.title}
          </Link>
        </h3>
        <div className="mt-auto flex items-end justify-between gap-3 pt-4">
          <div>
            <p className="text-xs text-ink-subtle">{closed ? (a.status === 'unsold' || a.status === 'cancelled' ? 'Highest bid' : 'Sold for') : a.bidCount > 0 ? 'Current bid' : 'Starting at'}</p>
            <p className="tabular text-lg font-semibold text-ink">{formatINR(a.bidCount > 0 ? a.currentPrice : a.startingPrice)}</p>
          </div>
          <div className="text-right">
            <p className="flex items-center justify-end gap-1 text-xs text-ink-subtle">
              <Gavel className="h-3 w-3" aria-hidden />
              {plural(a.bidCount, 'bid')}
            </p>
            <p className={cn('text-sm', endingSoon && 'font-medium')}>
              {live ? (
                <Countdown endTime={a.endTime} compact />
              ) : a.status === 'scheduled' ? (
                <span className="text-ink-muted">Opens {formatDateTime(a.startTime)}</span>
              ) : (
                <span className="text-ink-muted">Closed {formatDateTime(a.endTime)}</span>
              )}
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}

export function AuctionCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
      <Skeleton className="aspect-[4/3] rounded-none" />
      <div className="space-y-3 p-4">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-4 w-4/5" />
        <div className="flex justify-between pt-3">
          <Skeleton className="h-6 w-24" />
          <Skeleton className="h-6 w-16" />
        </div>
      </div>
    </div>
  );
}

export function AuctionGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('grid grid-cols-1 gap-5 min-[520px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4', className)}>{children}</div>;
}
