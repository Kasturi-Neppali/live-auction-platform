import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Armchair, Bike, Camera, Gem, Gavel, Music, Palette, Shirt, ShieldCheck, Timer, Watch, Zap, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { AnimatedPrice } from '@/components/AnimatedPrice';
import { AuctionCard, AuctionCardSkeleton, AuctionGrid } from '@/components/AuctionCard';
import { AuctionImage } from '@/components/AuctionImage';
import { Countdown } from '@/components/Countdown';
import { StatusBadge } from '@/components/StatusBadge';
import { buttonClass } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useAuctionRoom } from '@/features/auction/useAuctionRoom';
import { api } from '@/lib/api';
import { plural } from '@/lib/format';
import { useCategories, useDocumentTitle } from '@/lib/hooks';
import type { AuctionCard as Card, Paginated } from '@/lib/types';

const ICONS: Record<string, LucideIcon> = { watch: Watch, gem: Gem, palette: Palette, armchair: Armchair, camera: Camera, shirt: Shirt, music: Music, bike: Bike };

function useListing(params: string) {
  return useQuery({ queryKey: ['auctions', params], queryFn: () => api<Paginated<Card>>(`/auctions?${params}`) });
}

export default function HomePage() {
  useDocumentTitle('Live auctions for remarkable things');
  const featured = useListing('status=live&sort=most_bids&limit=1');
  const endingSoon = useListing('status=live&sort=ending_soon&limit=4');
  const categories = useCategories();
  const featuredId = featured.data?.items[0]?.id;
  const liveTotal = categories.data?.reduce((s, c) => s + c.liveCount, 0);

  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1.05fr_1fr] lg:gap-16">
          <div>
            <p className="eyebrow flex items-center gap-2">
              <span className="live-dot relative h-1.5 w-1.5 rounded-full bg-brand text-brand" aria-hidden />
              {liveTotal !== undefined ? `${plural(liveTotal, 'lot')} live right now` : 'Live auction house'}
            </p>
            <h1 className="mt-5 text-balance text-[44px] leading-[1.02] font-medium text-ink sm:text-6xl lg:text-[68px]">
              Remarkable things,
              <br />
              <em className="font-normal text-brand-text">bid on live.</em>
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-muted">
              Watches, art, design and more — sold in real time. Set a private maximum and let us bid for you, with every last-second bid giving everyone a fair chance to answer.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/auctions" className={buttonClass('primary', 'lg')}>
                Browse live auctions <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <Link to="/sell" className={buttonClass('outline', 'lg')}>
                Sell an item
              </Link>
            </div>
          </div>
          <div>{featured.isPending ? <Skeleton className="aspect-[5/6] w-full rounded-3xl" /> : featuredId ? <FeaturedLot id={featuredId} /> : <EmptyState title="No live auctions right now" body="New lots open every day — check the upcoming list." action={<Link className={buttonClass('outline')} to="/auctions?status=upcoming">See upcoming</Link>} />}</div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <div className="mb-8 flex items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Closing first</p>
            <h2 className="mt-2 text-3xl sm:text-4xl">Ending soon</h2>
          </div>
          <Link to="/auctions?sort=ending_soon" className="hidden items-center gap-1 text-sm font-medium text-brand-text hover:underline sm:flex">
            View all <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
        {endingSoon.isPending ? (
          <AuctionGrid>{Array.from({ length: 4 }, (_, i) => <AuctionCardSkeleton key={i} />)}</AuctionGrid>
        ) : endingSoon.error ? (
          <ErrorState error={endingSoon.error} onRetry={() => void endingSoon.refetch()} />
        ) : endingSoon.data.items.length === 0 ? (
          <EmptyState icon={<Gavel className="h-5 w-5" />} title="Nothing closing yet" body="All current lots have plenty of time left." />
        ) : (
          <AuctionGrid>{endingSoon.data.items.map((a, i) => <AuctionCard key={a.id} a={a} priority={i < 2} />)}</AuctionGrid>
        )}
      </section>

      <section className="border-y border-line bg-surface/60">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <p className="eyebrow">Departments</p>
          <h2 className="mt-2 text-3xl sm:text-4xl">Shop by category</h2>
          <div className="mt-8 grid grid-cols-2 gap-4 md:grid-cols-4">
            {categories.isPending
              ? Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="aspect-[4/3] rounded-2xl" />)
              : categories.data?.map((c) => {
                  const Icon = ICONS[c.icon] ?? Gavel;
                  return (
                    <Link key={c.id} to={`/auctions?category=${c.slug}`} className="group relative aspect-[4/3] overflow-hidden rounded-2xl border border-line">
                      <AuctionImage src={c.imageUrl} alt="" className="absolute inset-0 h-full w-full transition-transform duration-500 group-hover:scale-105" />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#0b0f0d]/85 via-[#0b0f0d]/25 to-transparent" />
                      <div className="absolute inset-x-0 bottom-0 p-4 text-[#f6f3ec]">
                        <Icon className="h-4 w-4 opacity-80" aria-hidden />
                        <p className="mt-1.5 font-serif text-lg leading-tight sm:text-xl">{c.name}</p>
                        <p className="text-xs opacity-80">{c.liveCount > 0 ? `${c.liveCount} live` : 'View lots'}</p>
                      </div>
                    </Link>
                  );
                })}
          </div>
        </div>
      </section>

      <section id="how-it-works" className="mx-auto max-w-7xl scroll-mt-24 px-4 py-20 sm:px-6">
        <div className="max-w-2xl">
          <p className="eyebrow">How it works</p>
          <h2 className="mt-2 text-3xl sm:text-4xl">Fair, fast and transparent bidding</h2>
        </div>
        <ol className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Gavel, title: 'Bid live', body: 'Every bid appears instantly for everyone in the room. Prices and clocks come from our server, so what you see is what counts.' },
            { icon: Zap, title: 'Or set a private maximum', body: "Auto-bid raises your bid only as much as needed. Nobody sees your maximum. On a tie, the earlier maximum wins." },
            { icon: Timer, title: 'No sniping', body: 'A bid in the last 30 seconds extends the clock so 30 seconds remain. Auctions end when bidding does.' },
            { icon: ShieldCheck, title: 'Pay securely', body: 'Winners pay through Razorpay with server-side verification. Only paying buyers can rate sellers.' },
          ].map((s, i) => (
            <li key={s.title} className="rounded-2xl border border-line bg-surface p-6">
              <div className="flex items-center justify-between">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-soft text-brand-text">
                  <s.icon className="h-5 w-5" aria-hidden />
                </span>
                <span className="tabular font-serif text-3xl text-line-strong" aria-hidden>
                  0{i + 1}
                </span>
              </div>
              <h3 className="mt-5 font-sans text-base font-semibold tracking-normal">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

/** The hero shows a real live lot and keeps it updating over the socket. */
function FeaturedLot({ id }: { id: string }) {
  const room = useAuctionRoom(id);
  const reduce = useReducedMotion();
  const a = room.data?.auction;
  if (!a) return <Skeleton className="aspect-[5/6] w-full rounded-3xl" />;
  return (
    <motion.div initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} className="relative">
      <Link to={`/auctions/${a.id}`} className="group block overflow-hidden rounded-3xl border border-line bg-surface shadow-lift">
        <div className="relative aspect-[4/3] overflow-hidden">
          <AuctionImage src={a.images[0]?.url} alt={a.title} eager className="h-full w-full transition-transform duration-700 group-hover:scale-[1.03]" />
          <div className="absolute left-4 top-4 flex gap-2">
            <StatusBadge status={a.status} className="bg-surface/95 shadow-card" />
            <span className="rounded-full bg-surface/95 px-2.5 py-0.5 text-xs font-medium text-ink shadow-card">Most bid on</span>
          </div>
        </div>
        <div className="p-5 sm:p-6">
          <p className="eyebrow">{a.category?.name}</p>
          <p className="mt-1.5 font-serif text-2xl leading-snug">{a.title}</p>
          <div className="mt-5 flex items-end justify-between gap-4">
            <div>
              <p className="text-xs text-ink-subtle">Current bid · {plural(a.bidCount, 'bid')}</p>
              <AnimatedPrice value={a.currentPrice} className="text-3xl font-semibold" />
            </div>
            <div className="text-right">
              <p className="text-xs text-ink-subtle">Ends in</p>
              <Countdown endTime={a.endTime} className="text-lg" />
            </div>
          </div>
        </div>
      </Link>
    </motion.div>
  );
}
