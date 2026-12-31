import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AuctionCard, AuctionCardSkeleton, AuctionGrid } from '@/components/AuctionCard';
import { PageContainer, PageHeader } from '@/components/Layout';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Dialog';
import { Input, Select } from '@/components/ui/Input';
import { Pagination } from '@/components/ui/Pagination';
import { Segmented } from '@/components/ui/Segmented';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { api } from '@/lib/api';
import { plural } from '@/lib/format';
import { useCategories, useDebounced, useDocumentTitle } from '@/lib/hooks';
import { CONDITION_LABEL, type AuctionCard as Card, type Condition, type Paginated } from '@/lib/types';

type Status = 'live' | 'upcoming' | 'ended';
const SORTS = [
  ['ending_soon', 'Ending soonest'],
  ['newest', 'Newly listed'],
  ['price_asc', 'Price: low to high'],
  ['price_desc', 'Price: high to low'],
  ['most_bids', 'Most bids'],
] as const;

/** All filter state lives in the URL, so results are shareable and survive refresh/back. */
export default function BrowsePage() {
  const [params, setParams] = useSearchParams();
  const status = (['live', 'upcoming', 'ended'].includes(params.get('status') ?? '') ? params.get('status') : 'live') as Status;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [q, setQ] = useState(params.get('q') ?? '');
  const debouncedQ = useDebounced(q, 350);
  const [filtersOpen, setFiltersOpen] = useState(false);
  useDocumentTitle(status === 'upcoming' ? 'Upcoming auctions' : status === 'ended' ? 'Past results' : 'Browse live auctions');

  const update = (patch: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    if (resetPage) next.delete('page');
    setParams(next, { replace: false });
  };

  useEffect(() => {
    if ((params.get('q') ?? '') !== debouncedQ) update({ q: debouncedQ || null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ]);

  const apiParams = new URLSearchParams();
  apiParams.set('status', status);
  apiParams.set('page', String(page));
  apiParams.set('limit', '12');
  for (const k of ['q', 'category', 'condition', 'sort']) if (params.get(k)) apiParams.set(k, params.get(k)!);
  for (const k of ['minPrice', 'maxPrice']) {
    const v = Number(params.get(k));
    if (params.get(k) && Number.isFinite(v) && v >= 0) apiParams.set(k, String(Math.round(v * 100)));
  }
  const query = useQuery({ queryKey: ['auctions', apiParams.toString()], queryFn: () => api<Paginated<Card>>(`/auctions?${apiParams}`), placeholderData: keepPreviousData });
  const activeFilters = ['q', 'category', 'condition', 'minPrice', 'maxPrice'].filter((k) => params.get(k)).length;

  const filters = <Filters params={params} update={update} />;

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Auctions"
        title={status === 'upcoming' ? 'Opening soon' : status === 'ended' ? 'Past results' : 'Live now'}
        description={status === 'live' ? 'Every lot below is accepting bids right now. Prices update live.' : status === 'upcoming' ? 'Preview lots before bidding opens and add them to your watchlist.' : 'Final prices from recently closed auctions.'}
      />

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" aria-hidden />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search watches, art, cameras…" className="h-11 pl-9" aria-label="Search auctions" />
        </div>
        <div className="flex gap-2">
          <div className="w-full sm:w-72">
            <Segmented<Status>
              label="Auction status"
              value={status}
              onChange={(v) => update({ status: v === 'live' ? null : v })}
              options={[
                { value: 'live', label: 'Live' },
                { value: 'upcoming', label: 'Upcoming' },
                { value: 'ended', label: 'Ended' },
              ]}
            />
          </div>
          <Button variant="outline" className="h-11 lg:hidden" onClick={() => setFiltersOpen(true)} leftIcon={<SlidersHorizontal className="h-4 w-4" aria-hidden />}>
            Filters{activeFilters > 0 ? ` (${activeFilters})` : ''}
          </Button>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="hidden lg:block" aria-label="Filters">
          {filters}
        </aside>
        <div>
          <div className="mb-4 flex items-center justify-between gap-3">
            <p className="text-sm text-ink-muted" aria-live="polite">
              {query.data ? plural(query.data.total, 'result') : 'Loading…'}
            </p>
            <label className="flex items-center gap-2 text-sm text-ink-muted">
              <span className="hidden sm:inline">Sort</span>
              <Select value={params.get('sort') ?? 'ending_soon'} onChange={(e) => update({ sort: e.target.value === 'ending_soon' ? null : e.target.value })} className="h-9 w-48" aria-label="Sort results">
                {SORTS.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </Select>
            </label>
          </div>
          {query.isPending ? (
            <AuctionGrid className="xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <AuctionCardSkeleton key={i} />)}</AuctionGrid>
          ) : query.error ? (
            <ErrorState title="We couldn't load auctions" error={query.error} onRetry={() => void query.refetch()} />
          ) : query.data.items.length === 0 ? (
            <EmptyState
              icon={<Search className="h-5 w-5" />}
              title="No lots match"
              body="Try a broader search, a different category, or clear your filters."
              action={activeFilters > 0 && <Button variant="outline" onClick={() => { setQ(''); update({ q: null, category: null, condition: null, minPrice: null, maxPrice: null }); }}>Clear filters</Button>}
            />
          ) : (
            <div className={query.isPlaceholderData ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
              <AuctionGrid className="xl:grid-cols-3">{query.data.items.map((a, i) => <AuctionCard key={a.id} a={a} priority={i < 3} />)}</AuctionGrid>
              <div className="mt-10">
                <Pagination page={query.data.page} pages={query.data.pages} onPage={(p) => { update({ page: String(p) }, false); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
              </div>
            </div>
          )}
        </div>
      </div>

      <Drawer open={filtersOpen} onOpenChange={setFiltersOpen} title="Filters">
        {filters}
        <Button className="mt-6 w-full" onClick={() => setFiltersOpen(false)}>
          Show results
        </Button>
      </Drawer>
    </PageContainer>
  );
}

function Filters({ params, update }: { params: URLSearchParams; update: (p: Record<string, string | null>) => void }) {
  const categories = useCategories();
  const category = params.get('category') ?? '';
  const conditions = new Set((params.get('condition') ?? '').split(',').filter(Boolean));
  const [min, setMin] = useState(params.get('minPrice') ?? '');
  const [max, setMax] = useState(params.get('maxPrice') ?? '');
  useEffect(() => {
    setMin(params.get('minPrice') ?? '');
    setMax(params.get('maxPrice') ?? '');
  }, [params]);

  const toggleCondition = (c: Condition) => {
    const next = new Set(conditions);
    if (next.has(c)) next.delete(c);
    else next.add(c);
    update({ condition: [...next].join(',') || null });
  };

  return (
    <div className="space-y-7">
      <fieldset>
        <legend className="eyebrow mb-3">Category</legend>
        <div className="space-y-0.5">
          {[{ slug: '', name: 'All categories', liveCount: undefined as number | undefined }, ...(categories.data ?? [])].map((c) => (
            <button
              key={c.slug || 'all'}
              onClick={() => update({ category: c.slug || null })}
              aria-pressed={category === c.slug}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors ${category === c.slug ? 'bg-brand-soft font-medium text-brand-text' : 'text-ink-muted hover:bg-sunken hover:text-ink'}`}
            >
              {c.name}
              {c.liveCount !== undefined && c.liveCount > 0 && <span className="tabular text-xs opacity-70">{c.liveCount}</span>}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="eyebrow mb-3">Condition</legend>
        <div className="space-y-2">
          {(Object.keys(CONDITION_LABEL) as Condition[]).map((c) => (
            <label key={c} className="flex cursor-pointer items-center gap-2.5 text-sm text-ink">
              <input type="checkbox" checked={conditions.has(c)} onChange={() => toggleCondition(c)} className="h-4 w-4 rounded border-line-strong accent-[var(--brand)]" />
              {CONDITION_LABEL[c]}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="eyebrow mb-3">Price (₹)</legend>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            update({ minPrice: min || null, maxPrice: max || null });
          }}
        >
          <div className="flex items-center gap-2">
            <Input aria-label="Minimum price in rupees" inputMode="numeric" placeholder="Min" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ''))} className="tabular h-9" />
            <span className="text-ink-subtle">–</span>
            <Input aria-label="Maximum price in rupees" inputMode="numeric" placeholder="Max" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ''))} className="tabular h-9" />
          </div>
          <Button type="submit" variant="secondary" size="sm" className="w-full">Apply price</Button>
        </form>
      </fieldset>

      {(category || conditions.size > 0 || params.get('minPrice') || params.get('maxPrice')) && (
        <button onClick={() => update({ category: null, condition: null, minPrice: null, maxPrice: null })} className="flex items-center gap-1.5 text-sm font-medium text-brand-text hover:underline">
          <X className="h-3.5 w-3.5" aria-hidden /> Clear all filters
        </button>
      )}
    </div>
  );
}
