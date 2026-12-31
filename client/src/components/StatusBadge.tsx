import { Badge } from './ui/Badge';
import type { AuctionStatus } from '@/lib/types';

export function StatusBadge({ status, className }: { status: AuctionStatus; className?: string }) {
  switch (status) {
    case 'live':
      return (
        <Badge tone="brand" className={className}>
          <span className="live-dot relative h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
          Live
        </Badge>
      );
    case 'scheduled':
      return <Badge tone="outline" className={className}>Upcoming</Badge>;
    case 'ended':
      return <Badge tone="neutral" className={className}>Ended</Badge>;
    case 'sold':
      return <Badge tone="solid" className={className}>Sold</Badge>;
    case 'unsold':
      return <Badge tone="neutral" className={className}>Unsold</Badge>;
    case 'cancelled':
      return <Badge tone="danger" className={className}>Cancelled</Badge>;
    case 'draft':
      return <Badge tone="outline" className={className}>Draft</Badge>;
  }
}
