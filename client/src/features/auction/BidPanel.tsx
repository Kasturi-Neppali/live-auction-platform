import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2, Clock, Eye, Info, Lock, ShieldCheck, TrendingUp, TriangleAlert, Zap } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { AnimatedPrice } from '@/components/AnimatedPrice';
import { Countdown, urgencyFor } from '@/components/Countdown';
import { Button, buttonClass } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Field, Input } from '@/components/ui/Input';
import { toast } from '@/components/ui/Toast';
import { WatchButton } from '@/components/WatchButton';
import { bidErrorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { useConfig, useServerNow } from '@/lib/hooks';
import { formatINR, parseRupeeInput } from '@/lib/money';
import type { AuctionRoomData } from '@/lib/types';
import type { AuctionRoom } from './useAuctionRoom';

interface Props {
  data: AuctionRoomData;
  room: Pick<AuctionRoom, 'placeBid' | 'setAutoBid' | 'cancelAutoBid' | 'viewers' | 'connection'>;
  isAuthed: boolean;
  onSellerCancel?: () => void;
  compact?: boolean;
}

export function BidPanel({ data, room, isAuthed, onSellerCancel, compact }: Props) {
  const { auction: a, viewer } = data;
  const now = useServerNow();
  const location = useLocation();
  const { data: config } = useConfig();
  const msLeft = new Date(a.endTime).getTime() - now;
  const started = new Date(a.startTime).getTime() <= now;
  const isLiveWindow = (a.status === 'live' || a.status === 'scheduled') && started && msLeft > 0;
  const closing = (a.status === 'live' || a.status === 'scheduled') && msLeft <= 0;
  const urgency = urgencyFor(msLeft);
  const finalMinute = isLiveWindow && urgency === 'final';

  return (
    <section
      aria-label="Bidding"
      className={cn(
        'rounded-2xl border bg-surface p-5 shadow-card transition-colors sm:p-6',
        finalMinute ? 'urgent-breathe border-urgent-fill/60' : 'border-line',
        compact && 'border-0 p-0 shadow-none sm:p-0',
      )}
    >
      <PriceBlock data={data} isLiveWindow={isLiveWindow} />

      <div className="mt-5 grid grid-cols-2 gap-3 border-y border-line py-4">
        <div>
          <p className="eyebrow flex items-center gap-1.5">
            <Clock className="h-3 w-3" aria-hidden /> {isLiveWindow || closing ? 'Ends in' : a.status === 'scheduled' ? 'Opens in' : 'Ended'}
          </p>
          <div className="mt-1 text-xl">
            {isLiveWindow || closing ? (
              <Countdown endTime={a.endTime} />
            ) : a.status === 'scheduled' ? (
              <Countdown endTime={a.startTime} className="text-ink" />
            ) : (
              <span className="text-base text-ink-muted">{formatDateTime(a.closedAt ?? a.endTime)}</span>
            )}
          </div>
          <AnimatePresence>
            {a.extensionCount > 0 && isLiveWindow && (
              <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="mt-1 text-xs font-medium text-urgent">
                Extended {a.extensionCount}× by late bids
              </motion.p>
            )}
          </AnimatePresence>
        </div>
        <div>
          <p className="eyebrow flex items-center gap-1.5">
            <Eye className="h-3 w-3" aria-hidden /> Watching now
          </p>
          <p className="tabular mt-1 text-xl font-semibold">{room.viewers ?? '—'}</p>
          <p className={cn('mt-1 flex items-center gap-1.5 text-xs', room.connection === 'live' ? 'text-brand-text' : 'text-ink-subtle')}>
            <span className={cn('relative h-1.5 w-1.5 rounded-full bg-current', room.connection === 'live' && 'live-dot')} aria-hidden />
            {room.connection === 'live' ? 'Live updates on' : room.connection === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
          </p>
        </div>
      </div>

      <div className="mt-5">
        {!isAuthed ? (
          <SignedOut isLive={isLiveWindow} next={location.pathname} />
        ) : viewer?.isSeller ? (
          <SellerState data={data} onCancel={onSellerCancel} />
        ) : isLiveWindow ? (
          <LiveBidding data={data} room={room} />
        ) : closing ? (
          <p className="rounded-xl bg-sunken px-4 py-3 text-sm text-ink-muted" role="status">
            Bidding has closed. Confirming the result…
          </p>
        ) : a.status === 'scheduled' ? (
          <div className="space-y-3">
            <p className="text-sm text-ink-muted">Bidding opens {formatDateTime(a.startTime)}. Watch this lot to get a reminder before it ends.</p>
            <WatchButton auctionId={a.id} title={a.title} variant="inline" className="w-full justify-center" />
          </div>
        ) : (
          <ClosedState data={data} />
        )}
      </div>

      {isLiveWindow && (
        <p className="mt-5 flex gap-2 text-xs leading-relaxed text-ink-subtle">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          Anti-sniping: a bid in the final {config?.antiSnipeSeconds ?? 30} seconds extends the clock so everyone gets a fair chance to respond.
        </p>
      )}
    </section>
  );
}

function PriceBlock({ data, isLiveWindow }: { data: AuctionRoomData; isLiveWindow: boolean }) {
  const a = data.auction;
  const sold = a.status === 'ended' || a.status === 'sold';
  const label = sold ? 'Winning bid' : a.bidCount > 0 ? 'Current bid' : 'Starting bid';
  return (
    <div>
      <p className="eyebrow">{label}</p>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <AnimatedPrice value={a.bidCount > 0 ? a.currentPrice : a.startingPrice} className="text-[40px] font-semibold leading-none tracking-tight text-ink" />
        <span className="text-sm text-ink-subtle">
          {a.bidCount} {a.bidCount === 1 ? 'bid' : 'bids'}
        </span>
      </div>
      {a.hasReserve && (
        <p className={cn('mt-2 inline-flex items-center gap-1.5 text-xs font-medium', a.reserveMet ? 'text-brand-text' : 'text-ink-muted')}>
          {a.reserveMet ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : <Lock className="h-3.5 w-3.5" aria-hidden />}
          {a.reserveMet ? 'Reserve met' : 'Reserve not yet met'}
        </p>
      )}
      {isLiveWindow && data.viewer && !data.viewer.isSeller && <LeadingBanner data={data} />}
    </div>
  );
}

function LeadingBanner({ data }: { data: AuctionRoomData }) {
  const v = data.viewer!;
  const reduce = useReducedMotion();
  if (!v.hasBid && !v.isLeader) return null;
  return (
    <AnimatePresence mode="wait" initial={false}>
      {v.isLeader ? (
        <motion.div
          key="lead"
          initial={reduce ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          className="mt-4 flex items-start gap-2.5 rounded-xl bg-brand-soft px-3.5 py-3 text-brand-text"
          role="status"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <div className="text-sm">
            <p className="font-semibold">You're the highest bidder</p>
            {v.myAutoBid?.active && <p className="mt-0.5 opacity-90">Auto-bid active up to {formatINR(v.myAutoBid.maxAmount)} — visible only to you.</p>}
          </div>
        </motion.div>
      ) : (
        <motion.div
          key="outbid"
          initial={reduce ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          className="mt-4 flex items-start gap-2.5 rounded-xl bg-urgent-soft px-3.5 py-3 text-urgent"
          role="alert"
        >
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <div className="text-sm">
            <p className="font-semibold">You've been outbid</p>
            <p className="mt-0.5 opacity-90">Bid {formatINR(data.auction.minNextBid)} or more to take the lead.</p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function LiveBidding({ data, room }: { data: AuctionRoomData; room: Props['room'] }) {
  const a = data.auction;
  const v = data.viewer;
  const [custom, setCustom] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);
  const [pending, setPending] = useState<number | 'custom' | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [autoOpen, setAutoOpen] = useState(false);
  const quick = [a.minNextBid, a.minNextBid + a.minIncrement, a.minNextBid + a.minIncrement * 4];

  const submit = async (amount: number, source: number | 'custom') => {
    setPending(source);
    try {
      const r = await room.placeBid(amount);
      if (r.isLeader) toast(r.replayed ? 'Bid already placed' : `Bid placed: ${formatINR(amount)}`, { tone: 'success', body: r.extended ? 'The clock was extended by your late bid.' : "You're the highest bidder." });
      else toast('Outbid instantly', { tone: 'urgent', body: `Another bidder's automatic bid beat ${formatINR(amount)}. Try a higher amount.` });
      setCustom('');
    } catch (err) {
      toast('Bid not placed', { tone: 'error', body: bidErrorMessage(err) });
    } finally {
      setPending(null);
    }
  };

  const guard = (amount: number, source: number | 'custom') => {
    // Fat-finger protection: confirm anything far above the current minimum.
    if (amount >= a.minNextBid * 3 && amount - a.minNextBid > a.minIncrement * 10) setConfirm(amount);
    else void submit(amount, source);
  };

  const onCustom = (e: FormEvent) => {
    e.preventDefault();
    const paise = parseRupeeInput(custom);
    if (paise === null) return setCustomError('Enter an amount in rupees, e.g. 25000');
    if (paise < a.minNextBid) return setCustomError(`Enter ${formatINR(a.minNextBid)} or more`);
    setCustomError(null);
    guard(paise, 'custom');
  };

  if (v?.isLeader) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-ink-muted">You're in the lead. {v.myAutoBid?.active ? 'Your auto-bid will respond to new bids automatically.' : 'Set an auto-bid so you are not caught out by late bids.'}</p>
        <Button variant="outline" className="w-full" leftIcon={<Zap className="h-4 w-4" aria-hidden />} onClick={() => setAutoOpen(true)}>
          {v.myAutoBid?.active ? 'Raise your maximum' : 'Set an auto-bid'}
        </Button>
        <AutoBidDialog open={autoOpen} onOpenChange={setAutoOpen} data={data} room={room} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-[13px] font-medium text-ink">Quick bid</p>
        <div className="grid grid-cols-3 gap-2">
          {quick.map((amt, i) => (
            <Button
              key={amt}
              variant={i === 0 ? 'primary' : 'outline'}
              className="tabular h-11 px-2 text-[13px] sm:text-sm"
              loading={pending === amt}
              disabled={pending !== null}
              onClick={() => guard(amt, amt)}
              aria-label={`Bid ${formatINR(amt)}`}
            >
              {formatINR(amt)}
            </Button>
          ))}
        </div>
      </div>

      <form onSubmit={onCustom} noValidate>
        <Field label="Your bid" error={customError ?? undefined} hint={`Minimum ${formatINR(a.minNextBid)} · increments of ${formatINR(a.minIncrement)}`}>
          {(f) => (
            <div className="flex gap-2">
              <Input {...f} prefix="₹" inputMode="decimal" autoComplete="off" placeholder={String(a.minNextBid / 100)} value={custom} onChange={(e) => setCustom(e.target.value)} className="tabular" />
              <Button type="submit" loading={pending === 'custom'} disabled={pending !== null}>
                Place bid
              </Button>
            </div>
          )}
        </Field>
      </form>

      <button onClick={() => setAutoOpen(true)} className="flex w-full items-center justify-between rounded-xl border border-dashed border-line-strong px-4 py-3 text-left transition-colors hover:border-brand hover:bg-brand-soft/40">
        <span className="flex items-center gap-3">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-soft text-brand-text">
            <Zap className="h-4 w-4" aria-hidden />
          </span>
          <span>
            <span className="block text-sm font-semibold text-ink">Auto-bid</span>
            <span className="block text-xs text-ink-muted">Set a private maximum. We bid only what's needed.</span>
          </span>
        </span>
        <TrendingUp className="h-4 w-4 text-ink-subtle" aria-hidden />
      </button>

      <AutoBidDialog open={autoOpen} onOpenChange={setAutoOpen} data={data} room={room} />
      <Dialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Confirm a large bid"
        description={confirm !== null ? `You're about to bid ${formatINR(confirm)}, well above the minimum of ${formatINR(a.minNextBid)}.` : undefined}
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Go back
            </Button>
            <Button
              onClick={() => {
                const amt = confirm!;
                setConfirm(null);
                void submit(amt, 'custom');
              }}
            >
              Bid {confirm !== null ? formatINR(confirm) : ''}
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-muted">Bids are binding. If you only want to pay what's necessary, use an auto-bid instead.</p>
      </Dialog>
    </div>
  );
}

export function AutoBidDialog({ open, onOpenChange, data, room }: { open: boolean; onOpenChange: (o: boolean) => void; data: AuctionRoomData; room: Props['room'] }) {
  const a = data.auction;
  const current = data.viewer?.myAutoBid?.active ? data.viewer.myAutoBid.maxAmount : null;
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const minimum = current ? Math.max(a.minNextBid, current + 100) : a.minNextBid;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const paise = parseRupeeInput(value);
    if (paise === null) return setError('Enter an amount in rupees');
    if (paise < minimum) return setError(`Your maximum must be at least ${formatINR(minimum)}`);
    setBusy(true);
    try {
      const r = await room.setAutoBid(paise);
      toast(r.isLeader ? 'Auto-bid set' : 'Auto-bid placed but outbid', {
        tone: r.isLeader ? 'success' : 'urgent',
        body: r.isLeader ? `We'll bid for you up to ${formatINR(paise)}. Current price ${formatINR(r.currentPrice)}.` : 'Another bidder has a higher (or earlier) maximum.',
      });
      setValue('');
      setError(null);
      onOpenChange(false);
    } catch (err) {
      setError(bidErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      await room.cancelAutoBid();
      toast('Auto-bid cancelled', { tone: 'info', body: 'Bids already placed still stand.' });
      onOpenChange(false);
    } catch (err) {
      setError(bidErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={current ? 'Raise your maximum' : 'Set an auto-bid'} description="Tell us the most you'd pay. We'll bid on your behalf — only as much as needed to keep you in the lead.">
      <form onSubmit={submit} noValidate className="space-y-4">
        {current && (
          <div className="flex items-center justify-between rounded-xl bg-brand-soft px-4 py-3 text-sm text-brand-text">
            <span>Your current maximum</span>
            <span className="tabular font-semibold">{formatINR(current)}</span>
          </div>
        )}
        <Field label="Maximum bid" error={error ?? undefined} hint={`At least ${formatINR(minimum)}`}>
          {(f) => <Input {...f} prefix="₹" inputMode="decimal" autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder={String(minimum / 100)} className="tabular" />}
        </Field>
        <ul className="space-y-2 text-[13px] text-ink-muted">
          <li className="flex gap-2"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> Your maximum is private. Other bidders never see it.</li>
          <li className="flex gap-2"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> If two maximums are equal, the one set first wins.</li>
        </ul>
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-between">
          {current ? (
            <Button variant="ghost" onClick={cancel} disabled={busy}>
              Cancel auto-bid
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" loading={busy}>
            {current ? 'Raise maximum' : 'Confirm auto-bid'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function SignedOut({ isLive, next }: { isLive: boolean; next: string }) {
  return (
    <div className="space-y-3">
      <Link to={`/login?next=${encodeURIComponent(next)}`} className={buttonClass('primary', 'lg', 'w-full')}>
        {isLive ? 'Sign in to bid' : 'Sign in'}
      </Link>
      <p className="text-center text-sm text-ink-muted">
        New here?{' '}
        <Link to={`/register?next=${encodeURIComponent(next)}`} className="font-medium text-brand-text underline-offset-2 hover:underline">
          Create a free account
        </Link>
      </p>
    </div>
  );
}

function SellerState({ data, onCancel }: { data: AuctionRoomData; onCancel?: () => void }) {
  const a = data.auction;
  const editable = a.bidCount === 0 && ['draft', 'scheduled', 'live'].includes(a.status);
  return (
    <div className="space-y-3">
      <p className="rounded-xl bg-sunken px-4 py-3 text-sm text-ink-muted">This is your listing. You can't bid on your own auctions.</p>
      {editable ? (
        <div className="grid grid-cols-2 gap-2">
          <Link to={`/sell/${a.id}/edit`} className={buttonClass('outline', 'md')}>
            Edit listing
          </Link>
          <Button variant="ghost" onClick={onCancel}>
            Cancel auction
          </Button>
        </div>
      ) : (
        ['live', 'scheduled'].includes(a.status) && <p className="text-xs text-ink-subtle">Listings can't be edited or cancelled once bidding has started.</p>
      )}
    </div>
  );
}

function ClosedState({ data }: { data: AuctionRoomData }) {
  const a = data.auction;
  const v = data.viewer;
  if (a.status === 'cancelled') return <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">This auction was cancelled. {a.cancelledReason}</p>;
  if (v?.isWinner) {
    return a.paymentStatus === 'paid' ? (
      <div className="flex items-start gap-2.5 rounded-xl bg-brand-soft px-4 py-3 text-sm text-brand-text">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <p>
          <span className="font-semibold">You won and paid for this lot.</span> The seller has been notified.
        </p>
      </div>
    ) : (
      <div className="space-y-3">
        <div className="flex items-start gap-2.5 rounded-xl bg-brand-soft px-4 py-3 text-sm text-brand-text">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p>
            <span className="font-semibold">You won this lot</span> for {formatINR(a.finalPrice ?? a.currentPrice)}.
          </p>
        </div>
        <Link to={`/checkout/${a.id}`} className={buttonClass('primary', 'lg', 'w-full')}>
          Pay {formatINR(a.finalPrice ?? a.currentPrice)}
        </Link>
      </div>
    );
  }
  if (a.status === 'unsold') return <p className="rounded-xl bg-sunken px-4 py-3 text-sm text-ink-muted">{a.bidCount === 0 ? 'This auction ended with no bids.' : 'This auction ended without meeting the reserve price.'}</p>;
  return (
    <p className="rounded-xl bg-sunken px-4 py-3 text-sm text-ink-muted">
      Sold to {a.winner?.alias ?? 'the highest bidder'} for <span className="tabular font-semibold text-ink">{formatINR(a.finalPrice ?? a.currentPrice)}</span>.
    </p>
  );
}
