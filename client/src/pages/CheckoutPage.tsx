import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2, FlaskConical, Lock, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { AuctionImage } from '@/components/AuctionImage';
import { PageContainer } from '@/components/Layout';
import { Button, buttonClass } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { api, ApiError } from '@/lib/api';
import { useConfig, useDocumentTitle } from '@/lib/hooks';
import { formatINR } from '@/lib/money';
import type { AuctionRoomData } from '@/lib/types';
import { RateSellerDialog } from './dashboard/RateSellerDialog';

interface Order {
  mode: 'razorpay' | 'demo';
  orderId: string;
  amount: number;
  currency: 'INR';
  keyId: string | null;
  title: string;
}

interface RazorpayResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}
declare global {
  interface Window {
    Razorpay?: new (opts: Record<string, unknown>) => { open: () => void; on: (ev: string, cb: (r: { error?: { description?: string } }) => void) => void };
  }
}

function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load Razorpay. Check your connection.'));
    document.body.appendChild(s);
  });
}

export default function CheckoutPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const qc = useQueryClient();
  const reduce = useReducedMotion();
  const { data: config } = useConfig();
  useDocumentTitle('Checkout');
  const q = useQuery({ queryKey: ['auction', id, user?.id ?? 'anon'], queryFn: () => api<AuctionRoomData>(`/auctions/${id}`) });
  const [paid, setPaid] = useState(false);
  const [rateOpen, setRateOpen] = useState(false);

  const done = () => {
    setPaid(true);
    void qc.invalidateQueries({ queryKey: ['me'] });
    void qc.invalidateQueries({ queryKey: ['auction', id] });
  };

  const pay = useMutation({
    mutationFn: async () => {
      const order = await api<Order>(`/payments/${id}/order`, { method: 'POST' });
      if (order.mode === 'demo') {
        await api(`/payments/${id}/demo-confirm`, { method: 'POST', body: { orderId: order.orderId } });
        return;
      }
      await loadRazorpay();
      await new Promise<void>((resolve, reject) => {
        const rzp = new window.Razorpay!({
          key: order.keyId,
          amount: order.amount,
          currency: order.currency,
          order_id: order.orderId,
          name: 'Lotwise',
          description: order.title,
          prefill: { name: user?.name, email: user?.email },
          theme: { color: '#0F5B46' },
          handler: async (resp: RazorpayResponse) => {
            try {
              // The server verifies the signature; the browser's word is never trusted.
              await api('/payments/verify', { method: 'POST', body: { auctionId: id, orderId: resp.razorpay_order_id, paymentId: resp.razorpay_payment_id, signature: resp.razorpay_signature } });
              resolve();
            } catch (e) {
              reject(e);
            }
          },
          modal: { ondismiss: () => reject(new ApiError(0, 'CANCELLED', 'Payment window closed.')) },
        });
        rzp.on('payment.failed', (r) => reject(new Error(r.error?.description ?? 'Payment failed')));
        rzp.open();
      });
    },
    onSuccess: done,
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'CANCELLED') return;
      toast('Payment not completed', { tone: 'error', body: (e as Error).message });
    },
  });

  if (q.isPending) {
    return (
      <PageContainer className="max-w-2xl">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="mt-6 h-80 w-full rounded-2xl" />
      </PageContainer>
    );
  }
  if (q.error) return <PageContainer className="max-w-2xl"><ErrorState error={q.error} onRetry={() => void q.refetch()} /></PageContainer>;
  const { auction: a, viewer } = q.data;
  const amount = a.finalPrice ?? a.currentPrice;

  if (!viewer?.isWinner) {
    return <PageContainer className="max-w-2xl"><ErrorState title="Nothing to pay here" error={new Error('Only the winning bidder can pay for this auction.')} /></PageContainer>;
  }

  if (paid || a.paymentStatus === 'paid') {
    return (
      <PageContainer className="max-w-xl text-center">
        <motion.div initial={reduce ? false : { scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 200, damping: 18 }} className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-brand text-brand-ink">
          <CheckCircle2 className="h-10 w-10" aria-hidden />
        </motion.div>
        <h1 className="mt-6 text-4xl">Payment confirmed</h1>
        <p className="mt-3 text-ink-muted">
          You paid <span className="tabular font-semibold text-ink">{formatINR(amount)}</span> for {a.title}. {a.seller.name} has been notified and will arrange delivery.
        </p>
        <div className="mt-8 flex flex-col justify-center gap-2 sm:flex-row">
          <Button onClick={() => setRateOpen(true)}>Rate the seller</Button>
          <Link to="/dashboard?tab=payments" className={buttonClass('outline')}>View receipts</Link>
        </div>
        <RateSellerDialog open={rateOpen} onOpenChange={setRateOpen} auctionId={a.id} sellerName={a.seller.name} />
      </PageContainer>
    );
  }

  const demo = config?.paymentMode !== 'razorpay';
  return (
    <PageContainer className="max-w-2xl">
      <p className="eyebrow">Checkout</p>
      <h1 className="mt-2 text-4xl">Complete your purchase</h1>
      <Card className="mt-8">
        <CardBody className="flex gap-4">
          <AuctionImage src={a.images[0]?.url} alt="" className="h-24 w-32 shrink-0 rounded-xl" />
          <div className="min-w-0">
            <p className="font-semibold">{a.title}</p>
            <p className="mt-1 text-sm text-ink-muted">Sold by {a.seller.name}</p>
            <p className="mt-1 text-sm text-ink-muted">Won with {a.bidCount} bids in the room</p>
          </div>
        </CardBody>
        <div className="border-t border-line px-5 py-4">
          <div className="flex items-center justify-between text-sm text-ink-muted">
            <span>Winning bid</span>
            <span className="tabular">{formatINR(amount)}</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-sm text-ink-muted">
            <span>Buyer's premium</span>
            <span>None</span>
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
            <span className="font-semibold">Total due</span>
            <span className="tabular text-2xl font-semibold">{formatINR(amount)}</span>
          </div>
        </div>
      </Card>

      {demo && (
        <div className="mt-6 flex gap-3 rounded-2xl border border-urgent-fill/50 bg-urgent-soft p-4 text-sm text-urgent" role="note">
          <FlaskConical className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">Demo payment</p>
            <p className="mt-0.5 opacity-90">Razorpay keys are not configured on this server, so this button simulates a successful payment. No real money moves and no card details are collected.</p>
          </div>
        </div>
      )}

      <Button size="lg" className="mt-6 w-full" loading={pay.isPending} onClick={() => pay.mutate()} leftIcon={<Lock className="h-4 w-4" aria-hidden />}>
        {demo ? `Complete demo payment of ${formatINR(amount)}` : `Pay ${formatINR(amount)} with Razorpay`}
      </Button>
      <p className="mt-4 flex items-center justify-center gap-2 text-xs text-ink-subtle">
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
        {demo ? 'Payments are recorded exactly as a real payment would be.' : 'Razorpay test mode. Your payment is verified on our server before it is confirmed.'}
      </p>
    </PageContainer>
  );
}
