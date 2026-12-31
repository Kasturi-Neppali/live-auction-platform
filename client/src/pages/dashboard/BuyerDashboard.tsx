import { useQuery } from '@tanstack/react-query';
import { Bookmark, CreditCard, Gavel, Trophy } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AuctionCard, AuctionCardSkeleton, AuctionGrid } from '@/components/AuctionCard';
import { AuctionImage } from '@/components/AuctionImage';
import { Countdown } from '@/components/Countdown';
import { PageContainer, PageHeader } from '@/components/Layout';
import { StatusBadge } from '@/components/StatusBadge';
import { Badge } from '@/components/ui/Badge';
import { buttonClass } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/Table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { api } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/format';
import { useDocumentTitle } from '@/lib/hooks';
import { formatINR } from '@/lib/money';
import type { AuctionCard as Card } from '@/lib/types';
import { RateSellerDialog } from './RateSellerDialog';

interface BidRow {
  auction: Card;
  myTopBid: number;
  myBidCount: number;
  isLeader: boolean;
  isWinner: boolean;
  myAutoBid: { maxAmount: number; active: boolean } | null;
}
interface WonRow {
  auction: Card;
  finalPrice: number;
  paymentStatus: 'pending' | 'paid';
  closedAt: string | null;
}
interface PaymentRow {
  id: string;
  auction: { id: string; title: string; image: string | null };
  amount: number;
  provider: 'razorpay' | 'demo';
  status: 'created' | 'paid' | 'failed';
  paymentId: string | null;
  paidAt: string | null;
  createdAt: string;
}

export default function BuyerDashboard() {
  useDocumentTitle('My bids');
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'active';
  const bids = useQuery({ queryKey: ['me', 'bids'], queryFn: () => api<{ items: BidRow[] }>('/me/bids') });
  const won = useQuery({ queryKey: ['me', 'won'], queryFn: () => api<{ items: WonRow[] }>('/me/won') });
  const watch = useQuery({ queryKey: ['watchlist', 'cards'], queryFn: () => api<{ items: Card[] }>('/me/watchlist') });
  const payments = useQuery({ queryKey: ['me', 'payments'], queryFn: () => api<{ payments: PaymentRow[] }>('/payments/mine') });

  const active = bids.data?.items.filter((b) => b.auction.status === 'live') ?? [];

  return (
    <PageContainer>
      <PageHeader eyebrow="Buying" title="Your bids" description="Track every lot you're bidding on, pay for wins and revisit your watchlist." actions={<Link to="/dashboard/selling" className={buttonClass('outline')}>Seller dashboard</Link>} />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v }, { replace: true })}>
        <TabsList>
          <TabsTrigger value="active" count={bids.data ? active.length : undefined}>Active bids</TabsTrigger>
          <TabsTrigger value="won" count={won.data?.items.length}>Won</TabsTrigger>
          <TabsTrigger value="watchlist" count={watch.data?.items.length}>Watchlist</TabsTrigger>
          <TabsTrigger value="payments" count={payments.data?.payments.length}>Payments</TabsTrigger>
        </TabsList>

        <TabsContent value="active">
          {bids.isPending ? <ListSkeleton /> : bids.error ? <ErrorState error={bids.error} onRetry={() => void bids.refetch()} /> : active.length === 0 ? (
            <EmptyState icon={<Gavel className="h-5 w-5" />} title="No active bids" body="Bids you place on live auctions show up here with your winning status." action={<Link to="/auctions" className={buttonClass('primary')}>Browse live auctions</Link>} />
          ) : (
            <ul className="space-y-3">
              {active.map((b) => (
                <li key={b.auction.id}>
                  <Link to={`/auctions/${b.auction.id}`} className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-3 transition-colors hover:bg-sunken/50 sm:p-4">
                    <AuctionImage src={b.auction.image} alt="" className="h-16 w-20 shrink-0 rounded-lg sm:h-20 sm:w-28" />
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-center gap-2 sm:hidden">
                        {b.isLeader ? <Badge tone="brand">Winning</Badge> : <Badge tone="urgent">Outbid</Badge>}
                        <Countdown endTime={b.auction.endTime} compact className="text-xs" />
                      </div>
                      <p className="line-clamp-2 font-medium sm:truncate">{b.auction.title}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
                        <span>Your top bid <span className="tabular font-medium text-ink">{formatINR(b.myTopBid)}</span></span>
                        {b.myAutoBid?.active && <span>Auto up to <span className="tabular font-medium text-ink">{formatINR(b.myAutoBid.maxAmount)}</span></span>}
                      </p>
                    </div>
                    <div className="hidden text-right sm:block">
                      <p className="tabular font-semibold">{formatINR(b.auction.currentPrice)}</p>
                      <Countdown endTime={b.auction.endTime} compact className="text-sm" />
                    </div>
                    <span className="hidden sm:block">{b.isLeader ? <Badge tone="brand">Winning</Badge> : <Badge tone="urgent">Outbid</Badge>}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>

        <TabsContent value="won">
          <WonTab query={won} />
        </TabsContent>

        <TabsContent value="watchlist">
          {watch.isPending ? (
            <AuctionGrid>{Array.from({ length: 4 }, (_, i) => <AuctionCardSkeleton key={i} />)}</AuctionGrid>
          ) : watch.error ? <ErrorState error={watch.error} onRetry={() => void watch.refetch()} /> : watch.data.items.length === 0 ? (
            <EmptyState icon={<Bookmark className="h-5 w-5" />} title="Your watchlist is empty" body="Tap the bookmark on any lot to follow it. We'll remind you before it ends." action={<Link to="/auctions" className={buttonClass('primary')}>Find something</Link>} />
          ) : (
            <AuctionGrid>{watch.data.items.map((a) => <AuctionCard key={a.id} a={a} />)}</AuctionGrid>
          )}
        </TabsContent>

        <TabsContent value="payments">
          {payments.isPending ? <ListSkeleton /> : payments.error ? <ErrorState error={payments.error} onRetry={() => void payments.refetch()} /> : payments.data.payments.length === 0 ? (
            <EmptyState icon={<CreditCard className="h-5 w-5" />} title="No payments yet" body="When you win an auction and pay, the receipt appears here." />
          ) : (
            <Table>
              <THead>
                <tr><Th>Item</Th><Th>Amount</Th><Th>Method</Th><Th>Status</Th><Th>Date</Th></tr>
              </THead>
              <TBody>
                {payments.data.payments.map((p) => (
                  <Tr key={p.id}>
                    <Td><Link className="font-medium hover:underline" to={`/auctions/${p.auction.id}`}>{p.auction.title}</Link></Td>
                    <Td className="tabular">{formatINR(p.amount)}</Td>
                    <Td>{p.provider === 'demo' ? <Badge tone="outline">Demo</Badge> : 'Razorpay'}</Td>
                    <Td>{p.status === 'paid' ? <Badge tone="brand">Paid</Badge> : p.status === 'failed' ? <Badge tone="danger">Failed</Badge> : <Badge tone="urgent">Awaiting</Badge>}</Td>
                    <Td className="text-ink-muted">{formatDateTime(p.paidAt ?? p.createdAt)}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </TabsContent>
      </Tabs>
    </PageContainer>
  );
}

function WonTab({ query }: { query: ReturnType<typeof useQuery<{ items: WonRow[] }>> }) {
  const ratings = useQuery({ queryKey: ['me', 'ratings'], queryFn: () => api<{ ratings: { auctionId: string; score: number }[] }>('/ratings/mine') });
  const [rating, setRating] = useState<WonRow | null>(null);
  const rated = new Set(ratings.data?.ratings.map((r) => r.auctionId));
  if (query.isPending) return <ListSkeleton />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data || query.data.items.length === 0) return <EmptyState icon={<Trophy className="h-5 w-5" />} title="No wins yet" body="Lots you win will appear here, ready for payment." />;
  return (
    <>
      <ul className="space-y-3">
        {query.data.items.map((w) => (
          <li key={w.auction.id} className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 sm:flex-row sm:items-center">
            <AuctionImage src={w.auction.image} alt="" className="h-20 w-28 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1">
              <Link to={`/auctions/${w.auction.id}`} className="font-medium hover:underline">{w.auction.title}</Link>
              <p className="mt-1 text-sm text-ink-muted">
                Won for <span className="tabular font-semibold text-ink">{formatINR(w.finalPrice)}</span>
                {w.closedAt && <> · {formatDate(w.closedAt)}</>}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge status={w.auction.status} />
              {w.paymentStatus === 'pending' ? (
                <Link to={`/checkout/${w.auction.id}`} className={buttonClass('primary', 'sm')}>Pay now</Link>
              ) : rated.has(w.auction.id) ? (
                <Badge tone="brand">Rated</Badge>
              ) : (
                <button className={buttonClass('outline', 'sm')} onClick={() => setRating(w)}>Rate seller</button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {rating && <RateSellerDialog open onOpenChange={(o) => !o && setRating(null)} auctionId={rating.auction.id} sellerName={rating.auction.seller.name} />}
    </>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-24 w-full rounded-2xl" />)}
    </div>
  );
}
