import { useMutation } from '@tanstack/react-query';
import { ChevronRight, Flag, MapPin } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { AnimatedPrice } from '@/components/AnimatedPrice';
import { Countdown, urgencyFor } from '@/components/Countdown';
import { PageContainer } from '@/components/Layout';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Dialog, Drawer } from '@/components/ui/Dialog';
import { Field, Select, Textarea } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/States';
import { Stars } from '@/components/ui/Stars';
import { toast } from '@/components/ui/Toast';
import { WatchButton } from '@/components/WatchButton';
import { BidHistory } from '@/features/auction/BidHistory';
import { BidPanel } from '@/features/auction/BidPanel';
import { Gallery } from '@/features/auction/Gallery';
import { useAuctionRoom } from '@/features/auction/useAuctionRoom';
import { WinDialog } from '@/features/auction/WinDialog';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { useDocumentTitle, useServerNow } from '@/lib/hooks';
import { formatINR } from '@/lib/money';
import { CONDITION_LABEL } from '@/lib/types';
import NotFoundPage from './NotFoundPage';

export default function AuctionPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const [won, setWon] = useState<{ amount: number } | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  const room = useAuctionRoom(id, {
    onClosed: (ev) => {
      if (user && ev.winner?.id === user.id && ev.finalPrice) setWon({ amount: ev.finalPrice });
      else if (ev.status === 'unsold') toast('Auction ended', { body: 'This lot closed without a sale.' });
      else toast('Hammer down', { body: `Sold for ${ev.finalPrice ? formatINR(ev.finalPrice) : ''}.` });
    },
    onExtended: () => toast('Clock extended', { tone: 'urgent', body: 'A late bid added time so everyone can respond.', durationMs: 3000 }),
    onOutbid: () => toast("You've been outbid", { tone: 'urgent', body: 'Bid again to retake the lead.' }),
  });
  const now = useServerNow();
  const data = room.data;
  useDocumentTitle(data?.auction.title);

  const cancel = useMutation({
    mutationFn: () => api(`/auctions/${id}/cancel`, { method: 'POST', body: {} }),
    onSuccess: () => {
      toast('Auction cancelled', { tone: 'success' });
      setCancelOpen(false);
      void room.refetch();
    },
    onError: (e) => toast('Could not cancel', { tone: 'error', body: (e as Error).message }),
  });

  if (room.isPending) return <AuctionSkeleton />;
  if (room.error) {
    if (room.error instanceof ApiError && room.error.status === 404) return <NotFoundPage what="auction" />;
    return (
      <PageContainer>
        <ErrorState title="We couldn't load this auction" error={room.error} onRetry={() => void room.refetch()} />
      </PageContainer>
    );
  }
  const { auction: a, bids, viewer } = data!;
  const msLeft = new Date(a.endTime).getTime() - now;
  const live = (a.status === 'live' || a.status === 'scheduled') && new Date(a.startTime).getTime() <= now && msLeft > 0;
  const canBidMobile = live && user && !viewer?.isSeller;

  return (
    <>
      <PageContainer className="pb-32 lg:pb-10">
        <nav aria-label="Breadcrumb" className="mb-5 flex items-center gap-1.5 text-sm text-ink-subtle">
          <Link to="/auctions" className="hover:text-ink">Auctions</Link>
          {a.category && (
            <>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden />
              <Link to={`/auctions?category=${a.category.slug}`} className="hover:text-ink">{a.category.name}</Link>
            </>
          )}
        </nav>

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-12">
          <div className="min-w-0">
            <Gallery images={a.images} title={a.title} />

            <div className="mt-8 lg:hidden">
              <TitleBlock a={a} />
            </div>

            <section className="mt-10" aria-labelledby="about">
              <h2 id="about" className="text-2xl">About this lot</h2>
              <p className="mt-4 whitespace-pre-line leading-relaxed text-ink-muted">{a.description}</p>
              <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-3">
                {[
                  ['Condition', CONDITION_LABEL[a.condition]],
                  ['Category', a.category?.name ?? '—'],
                  ['Starting bid', formatINR(a.startingPrice)],
                  ['Bid increment', formatINR(a.minIncrement)],
                  ['Opened', formatDateTime(a.startTime)],
                  [a.extensionCount > 0 ? 'Original close' : 'Closes', formatDateTime(a.extensionCount > 0 ? a.originalEndTime : a.endTime)],
                ].map(([k, v]) => (
                  <div key={k} className="bg-surface px-4 py-3">
                    <dt className="text-xs text-ink-subtle">{k}</dt>
                    <dd className="tabular mt-0.5 text-sm font-medium">{v}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="mt-10" aria-labelledby="seller">
              <h2 id="seller" className="text-2xl">Seller</h2>
              <Link to={`/sellers/${a.seller.id}`} className="mt-4 flex items-center gap-4 rounded-2xl border border-line bg-surface p-4 transition-colors hover:bg-sunken/60">
                <span className="grid h-12 w-12 place-items-center rounded-full bg-brand-soft font-serif text-lg text-brand-text" aria-hidden>
                  {a.seller.name[0]}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{a.seller.name}</p>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
                    {a.seller.ratingCount > 0 ? (
                      <span className="flex items-center gap-1.5">
                        <Stars value={a.seller.ratingAvg} /> {a.seller.ratingAvg.toFixed(1)} ({a.seller.ratingCount})
                      </span>
                    ) : (
                      <span>No ratings yet</span>
                    )}
                    {a.seller.city && (
                      <span className="flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" aria-hidden /> {a.seller.city}
                      </span>
                    )}
                  </p>
                </div>
                <ChevronRight className="h-4 w-4 text-ink-subtle" aria-hidden />
              </Link>
            </section>

            <section className="mt-10" aria-labelledby="history">
              <div className="flex items-baseline justify-between">
                <h2 id="history" className="text-2xl">Bid history</h2>
                <span className="text-sm text-ink-subtle">{a.bidCount} total</span>
              </div>
              <div className="mt-4">
                <BidHistory bids={bids} myId={user?.id} total={a.bidCount} />
              </div>
            </section>

            {user && !viewer?.isSeller && (
              <button onClick={() => setReportOpen(true)} className="mt-8 inline-flex items-center gap-1.5 text-sm text-ink-subtle hover:text-ink">
                <Flag className="h-3.5 w-3.5" aria-hidden /> Report this listing
              </button>
            )}
          </div>

          <aside className="hidden lg:block">
            <div className="sticky top-24 space-y-5">
              <TitleBlock a={a} />
              <BidPanel data={data!} room={room} isAuthed={Boolean(user)} onSellerCancel={() => setCancelOpen(true)} />
            </div>
          </aside>
          <div className="lg:hidden">
            <BidPanel data={data!} room={room} isAuthed={Boolean(user)} onSellerCancel={() => setCancelOpen(true)} />
          </div>
        </div>
      </PageContainer>

      {canBidMobile && (
        <div
          className={cn(
            'fixed inset-x-0 bottom-0 z-30 border-t bg-surface/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md lg:hidden',
            urgencyFor(msLeft) === 'final' ? 'border-urgent-fill' : 'border-line',
          )}
        >
          <div className="mx-auto flex max-w-xl items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-ink-subtle">{viewer?.isLeader ? "You're winning" : a.bidCount > 0 ? 'Current bid' : 'Starting bid'}</p>
              <p className="flex items-baseline gap-2">
                <AnimatedPrice value={a.bidCount > 0 ? a.currentPrice : a.startingPrice} className="text-lg font-semibold" />
                <Countdown endTime={a.endTime} compact className="text-sm" />
              </p>
            </div>
            <Button size="lg" variant={viewer?.isLeader ? 'outline' : 'primary'} onClick={() => setMobileOpen(true)}>
              {viewer?.isLeader ? 'Manage bid' : `Bid ${formatINR(a.minNextBid)}`}
            </Button>
          </div>
        </div>
      )}
      <Drawer open={mobileOpen} onOpenChange={setMobileOpen} title="Place a bid">
        <BidPanel data={data!} room={room} isAuthed={Boolean(user)} compact />
      </Drawer>

      <Dialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel this auction?"
        description="Watchers will no longer be able to bid. This can't be undone."
        footer={
          <>
            <Button variant="outline" onClick={() => setCancelOpen(false)}>Keep it live</Button>
            <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>Cancel auction</Button>
          </>
        }
      >
        <p className="text-sm text-ink-muted">Auctions can only be cancelled before the first bid.</p>
      </Dialog>
      <ReportDialog open={reportOpen} onOpenChange={setReportOpen} auctionId={a.id} />
      {won && <WinDialog open onOpenChange={(o) => !o && setWon(null)} title={a.title} amount={won.amount} auctionId={a.id} />}
    </>
  );
}

function TitleBlock({ a }: { a: NonNullable<ReturnType<typeof useAuctionRoom>['data']>['auction'] }) {
  return (
    <div>
      <div className="flex items-center gap-2">
        <StatusBadge status={a.status} />
        <span className="eyebrow">{a.category?.name}</span>
      </div>
      <h1 className="mt-3 text-balance text-3xl leading-tight sm:text-[34px]">{a.title}</h1>
      <div className="mt-4 flex items-center gap-2">
        <WatchButton auctionId={a.id} title={a.title} variant="inline" />
        <span className="tabular text-sm text-ink-subtle">{a.watchCount} watching</span>
      </div>
    </div>
  );
}

const REASONS = [
  ['counterfeit', 'Counterfeit or replica'],
  ['prohibited_item', 'Prohibited item'],
  ['misleading', 'Misleading description or photos'],
  ['shill_bidding', 'Suspicious bidding'],
  ['other', 'Something else'],
] as const;

function ReportDialog({ open, onOpenChange, auctionId }: { open: boolean; onOpenChange: (o: boolean) => void; auctionId: string }) {
  const [reason, setReason] = useState<string>('misleading');
  const [details, setDetails] = useState('');
  const m = useMutation({
    mutationFn: () => api('/reports', { method: 'POST', body: { auctionId, reason, details } }),
    onSuccess: () => {
      toast('Report sent', { tone: 'success', body: 'Our team will review this listing.' });
      onOpenChange(false);
      setDetails('');
    },
    onError: (e) => toast('Could not send report', { tone: 'error', body: (e as Error).message }),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Report this listing"
      description="Reports are private. The seller is not told who reported them."
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button loading={m.isPending} onClick={() => m.mutate()}>Send report</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Reason">
          {(f) => (
            <Select {...f} value={reason} onChange={(e) => setReason(e.target.value)}>
              {REASONS.map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Details" optional>
          {(f) => <Textarea {...f} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="What should our team look at?" />}
        </Field>
      </div>
    </Dialog>
  );
}

function AuctionSkeleton() {
  return (
    <PageContainer>
      <Skeleton className="mb-6 h-4 w-40" />
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-4">
          <Skeleton className="aspect-[4/3] w-full rounded-2xl" />
          <div className="flex gap-2">
            <Skeleton className="h-20 w-24" />
            <Skeleton className="h-20 w-24" />
          </div>
        </div>
        <div className="space-y-4">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-72 w-full rounded-2xl" />
        </div>
      </div>
    </PageContainer>
  );
}
