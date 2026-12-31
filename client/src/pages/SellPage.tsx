import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Info, Trash2, UploadCloud } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthProvider';
import { AuctionImage } from '@/components/AuctionImage';
import { PageContainer, PageHeader } from '@/components/Layout';
import { Button } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { Field, Input, Select, Textarea } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/States';
import { toast } from '@/components/ui/Toast';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useCategories, useConfig, useDocumentTitle } from '@/lib/hooks';
import { formatINR, rupeesToPaise } from '@/lib/money';
import { CONDITION_LABEL, type AuctionRoomData, type Condition } from '@/lib/types';

const rupees = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `Enter ${label}`)
    .refine((v) => /^\d+$/.test(v.replace(/,/g, '')), 'Whole rupees only')
    .transform((v) => Number(v.replace(/,/g, '')))
    .refine((v) => v >= 1 && v <= 100_000_000, 'Between ₹1 and ₹10 crore');

const schema = z
  .object({
    title: z.string().trim().min(5, 'At least 5 characters').max(120),
    description: z.string().trim().min(20, 'Describe the item in at least 20 characters').max(5000),
    categoryId: z.string().min(1, 'Choose a category'),
    condition: z.enum(['new', 'like_new', 'excellent', 'good', 'fair']),
    images: z.array(z.object({ url: z.string(), publicId: z.string().optional() })).min(1, 'Add at least one photo').max(8),
    startingPrice: rupees('a starting price'),
    minIncrement: rupees('an increment'),
    reservePrice: z.string().trim().optional(),
    startMode: z.enum(['now', 'later']),
    startAt: z.string().optional(),
    duration: z.enum(['1h', '1d', '3d', '7d', 'custom']),
    endAt: z.string().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.reservePrice) {
      const r = Number(v.reservePrice.replace(/,/g, ''));
      if (!/^\d+$/.test(v.reservePrice.replace(/,/g, ''))) ctx.addIssue({ code: 'custom', path: ['reservePrice'], message: 'Whole rupees only' });
      else if (r < v.startingPrice) ctx.addIssue({ code: 'custom', path: ['reservePrice'], message: 'Reserve must be at least the starting price' });
    }
    if (v.startMode === 'later' && (!v.startAt || Number.isNaN(new Date(v.startAt).getTime()))) ctx.addIssue({ code: 'custom', path: ['startAt'], message: 'Choose when bidding opens' });
    if (v.startMode === 'later' && v.startAt && new Date(v.startAt).getTime() < Date.now()) ctx.addIssue({ code: 'custom', path: ['startAt'], message: 'Start time must be in the future' });
    if (v.duration === 'custom') {
      if (!v.endAt || Number.isNaN(new Date(v.endAt).getTime())) ctx.addIssue({ code: 'custom', path: ['endAt'], message: 'Choose when bidding closes' });
    }
  });
type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

const DURATIONS = { '1h': 3_600_000, '1d': 86_400_000, '3d': 3 * 86_400_000, '7d': 7 * 86_400_000 } as const;
const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export default function SellPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const { user } = useAuth();
  useDocumentTitle(editing ? 'Edit listing' : 'Sell an item');
  const existing = useQuery({ queryKey: ['auction', id, user?.id ?? 'anon'], queryFn: () => api<AuctionRoomData>(`/auctions/${id}`), enabled: editing });

  if (editing && existing.isPending) {
    return (
      <PageContainer className="max-w-3xl">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="mt-8 h-96 w-full rounded-2xl" />
      </PageContainer>
    );
  }
  if (editing && existing.error) return <PageContainer><ErrorState error={existing.error} onRetry={() => void existing.refetch()} /></PageContainer>;
  if (editing && existing.data && (!existing.data.viewer?.isSeller || existing.data.auction.bidCount > 0 || !['draft', 'scheduled', 'live'].includes(existing.data.auction.status))) {
    return (
      <PageContainer className="max-w-3xl">
        <ErrorState title="This listing can't be edited" error={new Error(existing.data.auction.bidCount > 0 ? 'Bidding has started, so the listing is locked to protect bidders.' : 'Only the seller can edit an open listing.')} />
      </PageContainer>
    );
  }
  return <SellForm initial={existing.data} />;
}

function SellForm({ initial }: { initial?: AuctionRoomData }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const categories = useCategories();
  const a = initial?.auction;
  const isLiveEdit = a?.status === 'live';
  const [submitError, setSubmitError] = useState<string | null>(null);

  const { register, control, handleSubmit, watch, setValue, formState } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    defaultValues: a
      ? {
          title: a.title,
          description: a.description,
          categoryId: a.category?.id ?? '',
          condition: a.condition,
          images: a.images,
          startingPrice: String(a.startingPrice / 100),
          minIncrement: String(a.minIncrement / 100),
          reservePrice: initial?.viewer?.reservePrice ? String(initial.viewer.reservePrice / 100) : '',
          startMode: a.status === 'scheduled' || a.status === 'draft' ? 'later' : 'now',
          startAt: toLocalInput(new Date(a.startTime)),
          duration: 'custom',
          endAt: toLocalInput(new Date(a.endTime)),
        }
      : { title: '', description: '', categoryId: '', condition: 'excellent', images: [], startingPrice: '', minIncrement: '', reservePrice: '', startMode: 'now', duration: '3d', startAt: toLocalInput(new Date(Date.now() + 3_600_000)), endAt: '' },
  });
  const startMode = watch('startMode');
  const duration = watch('duration');
  const startingPrice = Number(watch('startingPrice') || 0);

  useEffect(() => {
    // Suggest a sensible increment (~2.5% of the start, rounded) until the seller types one.
    if (!a && startingPrice > 0 && !formState.dirtyFields.minIncrement) {
      const suggested = Math.max(10, Math.round((startingPrice * 0.025) / 10) * 10);
      setValue('minIncrement', String(suggested));
    }
  }, [startingPrice, a, setValue, formState.dirtyFields.minIncrement]);

  const submit = (publish: boolean) =>
    handleSubmit(async (v) => {
      setSubmitError(null);
      const startTime = v.startMode === 'later' && v.startAt ? new Date(v.startAt) : new Date();
      const endTime = v.duration === 'custom' ? new Date(v.endAt!) : new Date(startTime.getTime() + DURATIONS[v.duration]);
      const body = {
        title: v.title,
        description: v.description,
        categoryId: v.categoryId,
        condition: v.condition,
        images: v.images,
        startingPrice: rupeesToPaise(v.startingPrice),
        minIncrement: rupeesToPaise(v.minIncrement),
        reservePrice: v.reservePrice ? rupeesToPaise(Number(v.reservePrice.replace(/,/g, ''))) : null,
        ...(isLiveEdit ? {} : { startTime: startTime.toISOString() }),
        endTime: endTime.toISOString(),
      };
      try {
        const res = a
          ? await api<AuctionRoomData>(`/auctions/${a.id}`, { method: 'PATCH', body })
          : await api<AuctionRoomData>('/auctions', { method: 'POST', body: { ...body, publish } });
        void qc.invalidateQueries({ queryKey: ['auctions'] });
        void qc.invalidateQueries({ queryKey: ['auction', res.auction.id] });
        void qc.invalidateQueries({ queryKey: ['me'] });
        toast(a ? 'Listing updated' : publish ? 'Your auction is listed' : 'Draft saved', { tone: 'success' });
        navigate(publish || a ? `/auctions/${res.auction.id}` : '/dashboard/selling');
      } catch (e) {
        setSubmitError(e instanceof ApiError ? e.message : 'Could not save your listing.');
      }
    });

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader eyebrow={a ? 'Edit listing' : 'Sell'} title={a ? 'Edit your listing' : 'List an item for auction'} description="Clear photos and an honest description get more bids. Listings can be edited until the first bid arrives." />
      <form onSubmit={submit(true)} noValidate className="space-y-6">
        {submitError && <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">{submitError}</p>}

        <Card>
          <CardBody className="space-y-5">
            <h2 className="font-sans text-base font-semibold tracking-normal">Photos</h2>
            <Controller control={control} name="images" render={({ field, fieldState }) => <ImageUploader value={field.value} onChange={field.onChange} error={fieldState.error?.message} />} />
          </CardBody>
        </Card>

        <Card>
          <CardBody className="space-y-5">
            <h2 className="font-sans text-base font-semibold tracking-normal">Details</h2>
            <Field label="Title" error={formState.errors.title?.message}>
              {(f) => <Input {...f} {...register('title')} placeholder="e.g. Steel automatic chronograph, 41 mm" maxLength={120} />}
            </Field>
            <Field label="Description" error={formState.errors.description?.message} hint="Include measurements, provenance, flaws and what's included.">
              {(f) => <Textarea {...f} {...register('description')} rows={6} maxLength={5000} />}
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Category" error={formState.errors.categoryId?.message}>
                {(f) => (
                  <Select {...f} {...register('categoryId')}>
                    <option value="">Choose…</option>
                    {categories.data?.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Condition" error={formState.errors.condition?.message}>
                {(f) => (
                  <Select {...f} {...register('condition')}>
                    {(Object.keys(CONDITION_LABEL) as Condition[]).map((c) => (
                      <option key={c} value={c}>{CONDITION_LABEL[c]}</option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="space-y-5">
            <h2 className="font-sans text-base font-semibold tracking-normal">Pricing</h2>
            <div className="grid gap-5 sm:grid-cols-3">
              <Field label="Starting bid" error={formState.errors.startingPrice?.message}>
                {(f) => <Input {...f} prefix="₹" inputMode="numeric" className="tabular" {...register('startingPrice')} />}
              </Field>
              <Field label="Bid increment" error={formState.errors.minIncrement?.message} hint="Minimum raise per bid">
                {(f) => <Input {...f} prefix="₹" inputMode="numeric" className="tabular" {...register('minIncrement')} />}
              </Field>
              <Field label="Reserve price" optional error={formState.errors.reservePrice?.message} hint="Hidden minimum to sell">
                {(f) => <Input {...f} prefix="₹" inputMode="numeric" className="tabular" {...register('reservePrice')} />}
              </Field>
            </div>
            <p className="flex gap-2 rounded-xl bg-sunken px-4 py-3 text-[13px] text-ink-muted">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              If bidding ends below your reserve, the item doesn't sell. Bidders only see whether the reserve has been met — never the amount.
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="space-y-5">
            <h2 className="font-sans text-base font-semibold tracking-normal">Timing</h2>
            {!isLiveEdit && (
              <Controller
                control={control}
                name="startMode"
                render={({ field }) => (
                  <div className="max-w-xs">
                    <p className="mb-1.5 text-[13px] font-medium">Bidding opens</p>
                    <Segmented label="Bidding opens" value={field.value} onChange={field.onChange} options={[{ value: 'now', label: 'Immediately' }, { value: 'later', label: 'Schedule' }]} />
                  </div>
                )}
              />
            )}
            {startMode === 'later' && !isLiveEdit && (
              <Field label="Opens at" error={formState.errors.startAt?.message} className="max-w-xs">
                {(f) => <Input {...f} type="datetime-local" {...register('startAt')} />}
              </Field>
            )}
            <Controller
              control={control}
              name="duration"
              render={({ field }) => (
                <div>
                  <p className="mb-1.5 text-[13px] font-medium">Duration</p>
                  <Segmented label="Duration" value={field.value} onChange={field.onChange} options={[{ value: '1h', label: '1 hour' }, { value: '1d', label: '1 day' }, { value: '3d', label: '3 days' }, { value: '7d', label: '7 days' }, { value: 'custom', label: 'Custom' }]} />
                </div>
              )}
            />
            {duration === 'custom' && (
              <Field label="Closes at" error={formState.errors.endAt?.message} className="max-w-xs">
                {(f) => <Input {...f} type="datetime-local" {...register('endAt')} />}
              </Field>
            )}
          </CardBody>
        </Card>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {!a && (
            <Button variant="outline" size="lg" onClick={submit(false)} disabled={formState.isSubmitting}>
              Save as draft
            </Button>
          )}
          <Button type="submit" size="lg" loading={formState.isSubmitting}>
            {a ? 'Save changes' : startingPrice > 0 ? `List with ${formatINR(rupeesToPaise(startingPrice))} start` : 'List auction'}
          </Button>
        </div>
      </form>
    </PageContainer>
  );
}

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];

function ImageUploader({ value, onChange, error }: { value: { url: string; publicId?: string }[]; onChange: (v: { url: string; publicId?: string }[]) => void; error?: string }) {
  const { data: config } = useConfig();
  const maxMb = config?.maxUploadMb ?? 5;
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  const upload = async (files: FileList | File[]) => {
    const list = Array.from(files);
    setLocalError(null);
    const bad = list.find((f) => !ACCEPTED.includes(f.type));
    if (bad) return setLocalError(`"${bad.name}" isn't a JPEG, PNG or WebP image.`);
    const big = list.find((f) => f.size > maxMb * 1024 * 1024);
    if (big) return setLocalError(`"${big.name}" is larger than ${maxMb} MB.`);
    if (value.length + list.length > 8) return setLocalError('You can add up to 8 photos.');
    const form = new FormData();
    list.forEach((f) => form.append('images', f));
    setUploading(true);
    try {
      const res = await api<{ images: { url: string; publicId?: string }[] }>('/uploads', { method: 'POST', body: form });
      onChange([...value, ...res.images]);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    if (e.dataTransfer.files.length) void upload(e.dataTransfer.files);
  };

  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {value.map((img, i) => (
          <div key={img.url} className="group relative aspect-square overflow-hidden rounded-xl border border-line">
            <AuctionImage src={img.url} alt={`Photo ${i + 1}`} className="h-full w-full" />
            {i === 0 && <span className="absolute left-2 top-2 rounded-full bg-surface/95 px-2 py-0.5 text-[11px] font-medium">Cover</span>}
            <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-surface/95 text-danger shadow-card" aria-label={`Remove photo ${i + 1}`}>
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          </div>
        ))}
        {value.length < 8 && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={onDrop}
            disabled={uploading}
            className={cn('flex aspect-square flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed text-sm text-ink-muted transition-colors', drag ? 'border-brand bg-brand-soft' : 'border-line-strong hover:border-brand hover:text-ink')}
          >
            {uploading ? <UploadCloud className="h-6 w-6 animate-pulse" aria-hidden /> : <ImagePlus className="h-6 w-6" aria-hidden />}
            {uploading ? 'Uploading…' : value.length === 0 ? 'Add photos' : 'Add more'}
          </button>
        )}
      </div>
      <input ref={inputRef} type="file" accept={ACCEPTED.join(',')} multiple className="sr-only" onChange={(e) => e.target.files && void upload(e.target.files)} aria-label="Upload photos" />
      <p className={cn('mt-3 text-[13px]', localError || error ? 'text-danger' : 'text-ink-subtle')} role={localError || error ? 'alert' : undefined}>
        {localError ?? error ?? `JPEG, PNG or WebP up to ${maxMb} MB each. The first photo is the cover.`}
      </p>
    </div>
  );
}
