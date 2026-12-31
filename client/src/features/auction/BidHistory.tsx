import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Gavel, Zap } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { cn } from '@/lib/cn';
import { timeAgo } from '@/lib/format';
import { useServerNow } from '@/lib/hooks';
import { formatINR } from '@/lib/money';
import type { Bid } from '@/lib/types';

export function BidHistory({ bids, myId, total }: { bids: Bid[]; myId?: string; total: number }) {
  const reduce = useReducedMotion();
  const now = useServerNow();
  if (bids.length === 0) {
    return (
      <div className="flex flex-col items-center rounded-2xl border border-dashed border-line-strong px-6 py-10 text-center">
        <Gavel className="h-5 w-5 text-ink-subtle" aria-hidden />
        <p className="mt-3 font-serif text-lg">No bids yet</p>
        <p className="mt-1 text-sm text-ink-muted">Be the first — the opening bid sets the pace.</p>
      </div>
    );
  }
  return (
    <div>
      <ol className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface" aria-label="Bid history, newest first" aria-live="polite" aria-relevant="additions">
        <AnimatePresence initial={false}>
          {bids.map((b, i) => {
            const mine = b.bidder.id === myId;
            return (
              <motion.li
                key={b.id}
                layout={!reduce}
                initial={reduce ? false : { opacity: 0, y: -14, backgroundColor: 'var(--brand-soft)' }}
                animate={{ opacity: 1, y: 0, backgroundColor: 'rgba(0,0,0,0)' }}
                transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1], backgroundColor: { duration: 1.6 } }}
                className="flex items-center gap-3 px-4 py-3"
              >
                <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-semibold', i === 0 ? 'bg-brand text-brand-ink' : 'bg-sunken text-ink-muted')} aria-hidden>
                  {b.kind === 'auto' ? <Zap className="h-3.5 w-3.5" /> : b.bidder.alias[0]}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm">
                    <span className={cn('font-medium', mine && 'text-brand-text')}>{mine ? 'You' : b.bidder.alias}</span>
                    {b.kind === 'auto' && <Badge className="px-1.5 py-0 text-[10px]">Auto</Badge>}
                    {i === 0 && <Badge tone="brand" className="px-1.5 py-0 text-[10px]">Leading</Badge>}
                  </p>
                  <p className="text-xs text-ink-subtle">{timeAgo(b.createdAt, now)}</p>
                </div>
                <span className={cn('tabular text-sm font-semibold', i === 0 ? 'text-ink' : 'text-ink-muted')}>{formatINR(b.amount)}</span>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ol>
      {total > bids.length && <p className="mt-2 text-center text-xs text-ink-subtle">Showing the latest {bids.length} of {total} bids</p>}
    </div>
  );
}
