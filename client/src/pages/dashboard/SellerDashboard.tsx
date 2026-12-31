import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Gavel, IndianRupee, Package, Plus, Timer } from 'lucide-react';
import { Link } from 'react-router';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AuctionImage } from '@/components/AuctionImage';
import { PageContainer, PageHeader } from '@/components/Layout';
import { StatusBadge } from '@/components/StatusBadge';
import { Badge } from '@/components/ui/Badge';
import { Button, buttonClass } from '@/components/ui/Button';
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/Table';
import { toast } from '@/components/ui/Toast';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useDocumentTitle } from '@/lib/hooks';
import { formatINR, formatINRCompact } from '@/lib/money';
import type { AuctionCard } from '@/lib/types';

interface Stats {
  days: number;
  series: { date: string; revenue: number; bids: number }[];
  totals: { revenue: number; paidOrders: number; pendingRevenue: number; bidsInPeriod: number };
  statusCounts: Record<string, number>;
}
type Listing = AuctionCard & { rawStatus: string; paymentStatus: string; finalPrice: number | null; reservePrice: number | null };

const shortDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** Running total, so the chart steps up on the days payments actually arrived. */
function cumulative(series: Stats['series']) {
  let total = 0;
  return series.map((d) => ({ date: d.date, total: (total += d.revenue) }));
}

export function ChartTooltip({ active, payload, label, money }: { active?: boolean; payload?: { value: number }[]; label?: string; money?: boolean }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lift">
      <p className="text-ink-subtle">{label ? shortDate(label) : ''}</p>
      <p className="tabular mt-0.5 text-sm font-semibold">{money ? formatINR(payload[0].value) : `${payload[0].value} bids`}</p>
    </div>
  );
}

export default function SellerDashboard() {
  useDocumentTitle('Seller dashboard');
  const qc = useQueryClient();
  const stats = useQuery({ queryKey: ['me', 'seller-stats'], queryFn: () => api<Stats>('/me/seller-stats?days=30') });
  const listings = useQuery({ queryKey: ['me', 'listings'], queryFn: () => api<{ items: Listing[] }>('/me/listings') });
  const publish = useMutation({
    mutationFn: (id: string) => api(`/auctions/${id}/publish`, { method: 'POST' }),
    onSuccess: () => {
      toast('Draft published', { tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
    onError: (e) => toast('Could not publish', { tone: 'error', body: (e as Error).message }),
  });

  const active = (stats.data?.statusCounts.live ?? 0) + (stats.data?.statusCounts.scheduled ?? 0);
  const kpis = [
    { label: 'Revenue received', value: stats.data ? formatINR(stats.data.totals.revenue) : null, sub: stats.data ? `${stats.data.totals.paidOrders} paid orders` : '', icon: IndianRupee },
    { label: 'Awaiting payment', value: stats.data ? formatINR(stats.data.totals.pendingRevenue) : null, sub: `${stats.data?.statusCounts.ended ?? 0} won, unpaid`, icon: Timer },
    { label: 'Bids, last 30 days', value: stats.data ? stats.data.totals.bidsInPeriod.toLocaleString('en-IN') : null, sub: 'On your listings', icon: Gavel },
    { label: 'Active listings', value: stats.data ? String(active) : null, sub: `${stats.data?.statusCounts.live ?? 0} live · ${stats.data?.statusCounts.scheduled ?? 0} upcoming`, icon: Package },
  ];

  return (
    <PageContainer>
      <PageHeader eyebrow="Selling" title="Seller dashboard" description="Revenue and bidding activity across your listings, computed from real payments and bids." actions={<Link to="/sell" className={buttonClass('primary')}><Plus className="h-4 w-4" aria-hidden /> New listing</Link>} />

      {stats.error ? (
        <ErrorState error={stats.error} onRetry={() => void stats.refetch()} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {kpis.map((k) => (
              <Card key={k.label}>
                <CardBody className="p-4 sm:p-5">
                  <div className="flex items-center justify-between">
                    <p className="text-[13px] text-ink-muted">{k.label}</p>
                    <k.icon className="h-4 w-4 text-ink-subtle" aria-hidden />
                  </div>
                  {k.value === null ? <Skeleton className="mt-2 h-8 w-24" /> : <p className="tabular mt-2 text-2xl font-semibold sm:text-[28px]">{k.value}</p>}
                  <p className="mt-1 text-xs text-ink-subtle">{k.sub}</p>
                </CardBody>
              </Card>
            ))}
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Revenue received</CardTitle><span className="text-xs text-ink-subtle">Cumulative, last 30 days</span></CardHeader>
              <CardBody className="h-64 pl-1">
                {stats.isPending ? <Skeleton className="h-full w-full" /> : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={cumulative(stats.data.series)} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.28} />
                          <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} stroke="var(--line)" />
                      <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fill: 'var(--ink-subtle)', fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={24} />
                      <YAxis tickFormatter={(v: number) => formatINRCompact(v)} tick={{ fill: 'var(--ink-subtle)', fontSize: 11 }} tickLine={false} axisLine={false} width={56} />
                      <Tooltip content={<ChartTooltip money />} cursor={{ stroke: 'var(--line-strong)' }} />
                      <Area type="stepAfter" dataKey="total" stroke="var(--brand)" strokeWidth={2} fill="url(#rev)" />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </CardBody>
            </Card>
            <Card>
              <CardHeader><CardTitle>Bids on your listings</CardTitle><span className="text-xs text-ink-subtle">Per day</span></CardHeader>
              <CardBody className="h-64 pl-1">
                {stats.isPending ? <Skeleton className="h-full w-full" /> : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats.data.series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="var(--line)" />
                      <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fill: 'var(--ink-subtle)', fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={24} />
                      <YAxis allowDecimals={false} tick={{ fill: 'var(--ink-subtle)', fontSize: 11 }} tickLine={false} axisLine={false} width={32} />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: 'var(--sunken)' }} />
                      <Bar dataKey="bids" fill="var(--brand)" radius={[4, 4, 0, 0]} maxBarSize={18} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardBody>
            </Card>
          </div>
        </>
      )}

      <h2 className="mb-4 mt-12 text-2xl">Your listings</h2>
      {listings.isPending ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : listings.error ? (
        <ErrorState error={listings.error} onRetry={() => void listings.refetch()} />
      ) : listings.data.items.length === 0 ? (
        <EmptyState icon={<Package className="h-5 w-5" />} title="You haven't listed anything yet" body="List your first item in a couple of minutes." action={<Link to="/sell" className={buttonClass('primary')}>Create a listing</Link>} />
      ) : (
        <Table>
          <THead>
            <tr><Th>Item</Th><Th>Status</Th><Th>Price</Th><Th>Bids</Th><Th>Timing</Th><Th className="text-right">Actions</Th></tr>
          </THead>
          <TBody>
            {listings.data.items.map((l) => (
              <Tr key={l.id}>
                <Td>
                  <Link to={`/auctions/${l.id}`} className="flex items-center gap-3 font-medium hover:underline">
                    <AuctionImage src={l.image} alt="" className="h-10 w-12 shrink-0 rounded-md" />
                    <span className="line-clamp-1 max-w-[260px]">{l.title}</span>
                  </Link>
                </Td>
                <Td>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge status={l.status} />
                    {l.rawStatus === 'ended' && l.paymentStatus === 'pending' && <Badge tone="urgent">Unpaid</Badge>}
                  </div>
                </Td>
                <Td className="tabular">{formatINR(l.finalPrice ?? l.currentPrice)}</Td>
                <Td className="tabular">{l.bidCount}</Td>
                <Td className="text-ink-muted">{l.status === 'scheduled' || l.status === 'draft' ? `Opens ${formatDateTime(l.startTime)}` : `${l.status === 'live' ? 'Ends' : 'Ended'} ${formatDateTime(l.endTime)}`}</Td>
                <Td className="text-right">
                  {l.rawStatus === 'draft' ? (
                    <div className="flex justify-end gap-2">
                      <Link to={`/sell/${l.id}/edit`} className={buttonClass('ghost', 'sm')}>Edit</Link>
                      <Button size="sm" loading={publish.isPending && publish.variables === l.id} onClick={() => publish.mutate(l.id)}>Publish</Button>
                    </div>
                  ) : l.bidCount === 0 && ['scheduled', 'live'].includes(l.rawStatus) ? (
                    <Link to={`/sell/${l.id}/edit`} className={buttonClass('ghost', 'sm')}>Edit</Link>
                  ) : (
                    <Link to={`/auctions/${l.id}`} className={buttonClass('ghost', 'sm')}>View</Link>
                  )}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
    </PageContainer>
  );
}
