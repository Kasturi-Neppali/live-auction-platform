import { useQuery } from '@tanstack/react-query';
import { MapPin, Package } from 'lucide-react';
import { useParams } from 'react-router';
import { AuctionCard, AuctionGrid } from '@/components/AuctionCard';
import { PageContainer } from '@/components/Layout';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { Stars } from '@/components/ui/Stars';
import { api, ApiError } from '@/lib/api';
import { formatDate, timeAgo } from '@/lib/format';
import { useDocumentTitle } from '@/lib/hooks';
import type { AuctionCard as Card } from '@/lib/types';
import NotFoundPage from './NotFoundPage';

interface Profile {
  user: { id: string; name: string; city: string | null; bio: string | null; memberSince: string; ratingAvg: number; ratingCount: number; soldCount: number };
  listings: Card[];
  ratings: { id: string; score: number; comment: string; buyer: string; auction: { id: string; title: string } | null; createdAt: string }[];
}

export default function SellerProfilePage() {
  const { id = '' } = useParams();
  const q = useQuery({ queryKey: ['seller', id], queryFn: () => api<Profile>(`/users/${id}`) });
  useDocumentTitle(q.data?.user.name);
  if (q.isPending) {
    return (
      <PageContainer>
        <Skeleton className="h-32 w-full rounded-2xl" />
        <Skeleton className="mt-8 h-64 w-full rounded-2xl" />
      </PageContainer>
    );
  }
  if (q.error) {
    if (q.error instanceof ApiError && q.error.status === 404) return <NotFoundPage what="seller" />;
    return <PageContainer><ErrorState error={q.error} onRetry={() => void q.refetch()} /></PageContainer>;
  }
  const { user: u, listings, ratings } = q.data;
  return (
    <PageContainer>
      <header className="flex flex-col gap-6 rounded-3xl border border-line bg-surface p-6 sm:flex-row sm:items-center sm:p-8">
        <span className="grid h-20 w-20 shrink-0 place-items-center rounded-full bg-brand-soft font-serif text-3xl text-brand-text" aria-hidden>{u.name[0]}</span>
        <div className="min-w-0 flex-1">
          <p className="eyebrow">Seller</p>
          <h1 className="mt-1 text-3xl sm:text-4xl">{u.name}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-muted">
            {u.ratingCount > 0 ? <span className="flex items-center gap-1.5"><Stars value={u.ratingAvg} /> {u.ratingAvg.toFixed(1)} from {u.ratingCount} paid buyers</span> : <span>No ratings yet</span>}
            {u.city && <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden /> {u.city}</span>}
            <span>Member since {formatDate(u.memberSince)}</span>
            <span className="tabular">{u.soldCount} sold</span>
          </p>
          {u.bio && <p className="mt-3 max-w-2xl text-ink-muted">{u.bio}</p>}
        </div>
      </header>

      <section className="mt-12">
        <h2 className="mb-5 text-2xl">Open lots</h2>
        {listings.length === 0 ? <EmptyState icon={<Package className="h-5 w-5" />} title="No open lots right now" body="Check back soon." /> : <AuctionGrid>{listings.map((a) => <AuctionCard key={a.id} a={a} />)}</AuctionGrid>}
      </section>

      <section className="mt-12">
        <h2 className="mb-5 text-2xl">Reviews from buyers</h2>
        {ratings.length === 0 ? (
          <EmptyState title="No reviews yet" body="Only buyers who complete payment can leave a review." />
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {ratings.map((r) => (
              <li key={r.id} className="rounded-2xl border border-line bg-surface p-5">
                <div className="flex items-center justify-between">
                  <Stars value={r.score} />
                  <span className="text-xs text-ink-subtle">{timeAgo(r.createdAt)}</span>
                </div>
                {r.comment && <p className="mt-3 text-ink">"{r.comment}"</p>}
                <p className="mt-3 text-xs text-ink-subtle">{r.buyer}{r.auction && <> · bought {r.auction.title}</>}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </PageContainer>
  );
}
