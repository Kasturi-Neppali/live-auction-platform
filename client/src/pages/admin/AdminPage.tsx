import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, Gavel, IndianRupee, Search, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PageContainer, PageHeader } from '@/components/Layout';
import { StatusBadge } from '@/components/StatusBadge';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/Input';
import { Pagination } from '@/components/ui/Pagination';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/Table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { toast } from '@/components/ui/Toast';
import { ChartTooltip } from '@/pages/dashboard/SellerDashboard';
import { api } from '@/lib/api';
import { useAuth } from '@/auth/AuthProvider';
import { formatDate, formatDateTime } from '@/lib/format';
import { useDebounced, useDocumentTitle } from '@/lib/hooks';
import { formatINR } from '@/lib/money';
import type { AuctionCard, AuctionStatus, Category, Paginated, User } from '@/lib/types';

interface Stats {
  users: number;
  suspendedUsers: number;
  auctionsByStatus: Record<AuctionStatus, number>;
  gmv: number;
  paidOrders: number;
  totalBids: number;
  openReports: number;
  bidsByDay: { date: string; bids: number }[];
}

export default function AdminPage() {
  useDocumentTitle('Admin');
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'overview';
  return (
    <PageContainer>
      <PageHeader eyebrow="Admin console" title="Platform overview" description="Moderate users, auctions, categories and reports. Every figure is computed live from the database." />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v }, { replace: true })}>
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="auctions">Auctions</TabsTrigger>
          <TabsTrigger value="categories">Categories</TabsTrigger>
          <TabsTrigger value="reports">Reports</TabsTrigger>
        </TabsList>
        <TabsContent value="overview"><Overview /></TabsContent>
        <TabsContent value="users"><UsersTab /></TabsContent>
        <TabsContent value="auctions"><AuctionsTab /></TabsContent>
        <TabsContent value="categories"><CategoriesTab /></TabsContent>
        <TabsContent value="reports"><ReportsTab /></TabsContent>
      </Tabs>
    </PageContainer>
  );
}

function Overview() {
  const q = useQuery({ queryKey: ['admin', 'stats'], queryFn: () => api<Stats>('/admin/stats'), refetchInterval: 30_000 });
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const s = q.data;
  const live = s ? s.auctionsByStatus.live + s.auctionsByStatus.scheduled : 0;
  const kpis = [
    { label: 'Users', value: s?.users.toLocaleString('en-IN'), sub: s ? `${s.suspendedUsers} suspended` : '', icon: Users },
    { label: 'Open auctions', value: s ? String(live) : undefined, sub: s ? `${s.auctionsByStatus.live} live · ${s.auctionsByStatus.scheduled} upcoming` : '', icon: Gavel },
    { label: 'Paid volume (GMV)', value: s ? formatINR(s.gmv) : undefined, sub: s ? `${s.paidOrders} paid orders` : '', icon: IndianRupee },
    { label: 'Open reports', value: s ? String(s.openReports) : undefined, sub: s ? `${s.totalBids.toLocaleString('en-IN')} bids all-time` : '', icon: Flag },
  ];
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardBody className="p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <p className="text-[13px] text-ink-muted">{k.label}</p>
                <k.icon className="h-4 w-4 text-ink-subtle" aria-hidden />
              </div>
              {k.value === undefined ? <Skeleton className="mt-2 h-8 w-20" /> : <p className="tabular mt-2 text-2xl font-semibold sm:text-[28px]">{k.value}</p>}
              <p className="mt-1 text-xs text-ink-subtle">{k.sub}</p>
            </CardBody>
          </Card>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader><CardTitle>Bids per day</CardTitle><span className="text-xs text-ink-subtle">Last 14 days</span></CardHeader>
          <CardBody className="h-64 pl-1">
            {!s ? <Skeleton className="h-full w-full" /> : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={s.bidsByDay} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--line)" />
                  <XAxis dataKey="date" tickFormatter={(d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} tick={{ fill: 'var(--ink-subtle)', fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={20} />
                  <YAxis allowDecimals={false} tick={{ fill: 'var(--ink-subtle)', fontSize: 11 }} tickLine={false} axisLine={false} width={32} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: 'var(--sunken)' }} />
                  <Bar dataKey="bids" fill="var(--brand)" radius={[4, 4, 0, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader><CardTitle>Auctions by status</CardTitle></CardHeader>
          <CardBody>
            {!s ? <Skeleton className="h-48 w-full" /> : (
              <ul className="space-y-3">
                {(Object.entries(s.auctionsByStatus) as [AuctionStatus, number][]).map(([status, n]) => {
                  const total = Object.values(s.auctionsByStatus).reduce((a, b) => a + b, 0) || 1;
                  return (
                    <li key={status}>
                      <div className="flex items-center justify-between text-sm">
                        <StatusBadge status={status} />
                        <span className="tabular font-medium">{n}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-sunken">
                        <div className="h-full rounded-full bg-brand" style={{ width: `${(n / total) * 100}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative w-full sm:max-w-xs">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" aria-hidden />
      <Input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pl-9" aria-label={placeholder} />
    </div>
  );
}

function UsersTab() {
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  const list = useQuery({
    queryKey: ['admin', 'users', dq, page],
    queryFn: () => api<Paginated<User & { ratingAvg: number; ratingCount: number }>>(`/admin/users?page=${page}&q=${encodeURIComponent(dq)}`),
    placeholderData: keepPreviousData,
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<Pick<User, 'status' | 'role'>> }) => api(`/admin/users/${id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      toast('User updated', { tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: (e) => toast('Update failed', { tone: 'error', body: (e as Error).message }),
  });
  return (
    <div className="space-y-4">
      <SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search name or email" />
      {list.isPending ? <Skeleton className="h-80 w-full rounded-2xl" /> : list.error ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : list.data.items.length === 0 ? <EmptyState title="No users found" /> : (
        <>
          <Table>
            <THead><tr><Th>User</Th><Th>Role</Th><Th>Status</Th><Th>Rating</Th><Th>Joined</Th><Th className="text-right">Actions</Th></tr></THead>
            <TBody>
              {list.data.items.map((u) => (
                <Tr key={u.id}>
                  <Td><p className="font-medium">{u.name}</p><p className="text-xs text-ink-subtle">{u.email}</p></Td>
                  <Td>{u.role === 'admin' ? <Badge tone="solid">Admin</Badge> : <Badge>User</Badge>}</Td>
                  <Td>{u.status === 'active' ? <Badge tone="brand">Active</Badge> : <Badge tone="danger">Suspended</Badge>}</Td>
                  <Td className="tabular">{u.ratingCount > 0 ? `${u.ratingAvg.toFixed(1)} (${u.ratingCount})` : '—'}</Td>
                  <Td className="text-ink-muted">{formatDate(u.createdAt)}</Td>
                  <Td className="text-right">
                    {u.id === me?.id ? <span className="text-xs text-ink-subtle">You</span> : (
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: u.id, body: { role: u.role === 'admin' ? 'user' : 'admin' } })}>{u.role === 'admin' ? 'Remove admin' : 'Make admin'}</Button>
                        <Button size="sm" variant={u.status === 'active' ? 'outline' : 'primary'} onClick={() => update.mutate({ id: u.id, body: { status: u.status === 'active' ? 'suspended' : 'active' } })}>{u.status === 'active' ? 'Suspend' : 'Reactivate'}</Button>
                      </div>
                    )}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination page={page} pages={list.data.pages} onPage={setPage} />
        </>
      )}
    </div>
  );
}

const STATUSES: AuctionStatus[] = ['live', 'scheduled', 'ended', 'sold', 'unsold', 'draft', 'cancelled'];

function AuctionsTab() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [cancelTarget, setCancelTarget] = useState<AuctionCard | null>(null);
  const [reason, setReason] = useState('');
  const dq = useDebounced(q);
  const list = useQuery({
    queryKey: ['admin', 'auctions', dq, status, page],
    queryFn: () => api<Paginated<AuctionCard & { rawStatus: AuctionStatus; openReports: number }>>(`/admin/auctions?page=${page}&q=${encodeURIComponent(dq)}${status ? `&status=${status}` : ''}`),
    placeholderData: keepPreviousData,
  });
  const cancel = useMutation({
    mutationFn: () => api(`/admin/auctions/${cancelTarget!.id}/cancel`, { method: 'POST', body: { reason: reason || undefined } }),
    onSuccess: () => {
      toast('Auction removed', { tone: 'success', body: 'Bidders were notified.' });
      setCancelTarget(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: (e) => toast('Could not cancel', { tone: 'error', body: (e as Error).message }),
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row">
        <SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search titles" />
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="sm:w-48" aria-label="Filter by status">
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
        </Select>
      </div>
      {list.isPending ? <Skeleton className="h-80 w-full rounded-2xl" /> : list.error ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : list.data.items.length === 0 ? <EmptyState title="No auctions match" /> : (
        <>
          <Table>
            <THead><tr><Th>Lot</Th><Th>Seller</Th><Th>Status</Th><Th>Price</Th><Th>Bids</Th><Th>Ends</Th><Th className="text-right">Actions</Th></tr></THead>
            <TBody>
              {list.data.items.map((a) => (
                <Tr key={a.id}>
                  <Td><Link to={`/auctions/${a.id}`} className="line-clamp-1 max-w-[240px] font-medium hover:underline">{a.title}</Link>{a.openReports > 0 && <Badge tone="danger" className="mt-1">{a.openReports} report{a.openReports > 1 ? 's' : ''}</Badge>}</Td>
                  <Td className="text-ink-muted">{a.seller.name}</Td>
                  <Td><StatusBadge status={a.rawStatus} /></Td>
                  <Td className="tabular">{formatINR(a.currentPrice)}</Td>
                  <Td className="tabular">{a.bidCount}</Td>
                  <Td className="text-ink-muted">{formatDateTime(a.endTime)}</Td>
                  <Td className="text-right">{['live', 'scheduled', 'draft'].includes(a.rawStatus) && <Button size="sm" variant="outline" onClick={() => setCancelTarget(a)}>Remove</Button>}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination page={page} pages={list.data.pages} onPage={setPage} />
        </>
      )}
      <Dialog
        open={cancelTarget !== null}
        onOpenChange={(o) => !o && setCancelTarget(null)}
        title="Remove this auction?"
        description={cancelTarget ? `"${cancelTarget.title}" will be cancelled and ${cancelTarget.bidCount} bid(s) voided. Bidders are notified.` : undefined}
        footer={<><Button variant="outline" onClick={() => setCancelTarget(null)}>Keep</Button><Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>Remove auction</Button></>}
      >
        <Field label="Reason shown to users" optional>{(f) => <Textarea {...f} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Listing violates our counterfeit policy" />}</Field>
      </Dialog>
    </div>
  );
}

function CategoriesTab() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['admin', 'categories'], queryFn: () => api<{ categories: Category[] }>('/admin/categories') });
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const toggle = useMutation({
    mutationFn: (c: Category) => api(`/admin/categories/${c.id}`, { method: 'PATCH', body: { active: !c.active } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'categories'] });
      void qc.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (e) => toast('Update failed', { tone: 'error', body: (e as Error).message }),
  });
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Button onClick={() => setEditing('new')}>Add category</Button></div>
      {list.isPending ? <Skeleton className="h-64 w-full rounded-2xl" /> : list.error ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : (
        <Table>
          <THead><tr><Th>Name</Th><Th>Slug</Th><Th>Live</Th><Th>Total</Th><Th>Visible</Th><Th className="text-right">Actions</Th></tr></THead>
          <TBody>
            {list.data.categories.map((c) => (
              <Tr key={c.id}>
                <Td className="font-medium">{c.name}</Td>
                <Td className="text-ink-muted">{c.slug}</Td>
                <Td className="tabular">{c.liveCount}</Td>
                <Td className="tabular">{c.totalCount}</Td>
                <Td>{c.active ? <Badge tone="brand">Visible</Badge> : <Badge>Hidden</Badge>}</Td>
                <Td className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(c)}>Edit</Button>
                    <Button size="sm" variant="outline" onClick={() => toggle.mutate(c)}>{c.active ? 'Hide' : 'Show'}</Button>
                  </div>
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      {editing && <CategoryDialog category={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function CategoryDialog({ category, onClose }: { category: Category | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(category?.name ?? '');
  const [slug, setSlug] = useState(category?.slug ?? '');
  const [description, setDescription] = useState(category?.description ?? '');
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => (category ? api(`/admin/categories/${category.id}`, { method: 'PATCH', body: { name, slug, description } }) : api('/admin/categories', { method: 'POST', body: { name, slug, description } })),
    onSuccess: () => {
      toast(category ? 'Category updated' : 'Category added', { tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['admin', 'categories'] });
      void qc.invalidateQueries({ queryKey: ['categories'] });
      onClose();
    },
    onError: (e) => setError((e as Error).message),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError('Name must be at least 2 characters');
    if (!/^[a-z0-9-]{2,50}$/.test(slug)) return setError('Slug: 2-50 lowercase letters, numbers or dashes');
    setError(null);
    save.mutate();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={category ? 'Edit category' : 'New category'}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <Field label="Name">{(f) => <Input {...f} value={name} onChange={(e) => { setName(e.target.value); if (!category) setSlug(e.target.value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')); }} />}</Field>
        <Field label="Slug" hint="Used in URLs, e.g. /auctions?category=watches">{(f) => <Input {...f} value={slug} onChange={(e) => setSlug(e.target.value)} />}</Field>
        <Field label="Description" optional>{(f) => <Textarea {...f} maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>Save</Button>
        </div>
      </form>
    </Dialog>
  );
}

interface ReportRow {
  id: string;
  reason: string;
  details: string;
  status: 'open' | 'resolved' | 'dismissed';
  resolutionNote: string | null;
  auction: { id: string; title: string; status: string } | null;
  reporter: { id: string; name: string; email: string } | null;
  createdAt: string;
}

function ReportsTab() {
  const qc = useQueryClient();
  const [status, setStatus] = useState('open');
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: ['admin', 'reports', status, page], queryFn: () => api<Paginated<ReportRow>>(`/admin/reports?page=${page}${status ? `&status=${status}` : ''}`), placeholderData: keepPreviousData });
  const act = useMutation({
    mutationFn: ({ id, next }: { id: string; next: 'resolved' | 'dismissed' }) => api(`/admin/reports/${id}`, { method: 'PATCH', body: { status: next } }),
    onSuccess: () => {
      toast('Report updated', { tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['admin'] });
    },
  });
  return (
    <div className="space-y-4">
      <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="sm:w-48" aria-label="Filter reports">
        <option value="open">Open</option>
        <option value="resolved">Resolved</option>
        <option value="dismissed">Dismissed</option>
        <option value="">All</option>
      </Select>
      {list.isPending ? <Skeleton className="h-64 w-full rounded-2xl" /> : list.error ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : list.data.items.length === 0 ? (
        <EmptyState icon={<Flag className="h-5 w-5" />} title={status === 'open' ? 'No open reports' : 'No reports'} body="Reports from users about listings appear here." />
      ) : (
        <>
          <ul className="space-y-3">
            {list.data.items.map((r) => (
              <li key={r.id} className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={r.status === 'open' ? 'urgent' : 'neutral'}>{r.status}</Badge>
                      <span className="text-sm font-medium">{r.reason.replace('_', ' ')}</span>
                      <span className="text-xs text-ink-subtle">{formatDateTime(r.createdAt)}</span>
                    </div>
                    {r.auction && <Link to={`/auctions/${r.auction.id}`} className="mt-2 block font-medium hover:underline">{r.auction.title}</Link>}
                    {r.details && <p className="mt-1 text-sm text-ink-muted">{r.details}</p>}
                    {r.reporter && <p className="mt-2 text-xs text-ink-subtle">Reported by {r.reporter.name} ({r.reporter.email})</p>}
                  </div>
                  {r.status === 'open' && (
                    <div className="flex shrink-0 gap-2">
                      <Button size="sm" variant="outline" onClick={() => act.mutate({ id: r.id, next: 'dismissed' })}>Dismiss</Button>
                      <Button size="sm" onClick={() => act.mutate({ id: r.id, next: 'resolved' })}>Mark resolved</Button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={page} pages={list.data.pages} onPage={setPage} />
        </>
      )}
    </div>
  );
}
