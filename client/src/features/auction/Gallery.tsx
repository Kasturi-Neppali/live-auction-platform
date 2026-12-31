import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Expand } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { AuctionImage } from '@/components/AuctionImage';
import { Dialog } from '@/components/ui/Dialog';
import { cn } from '@/lib/cn';

export function Gallery({ images, title }: { images: { url: string }[]; title: string }) {
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(false);
  const reduce = useReducedMotion();
  const count = images.length;
  const go = (d: number) => setIndex((i) => (i + d + count) % count);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') go(1);
    if (e.key === 'ArrowLeft') go(-1);
  };
  const current = images[index]?.url;

  return (
    <div className="space-y-3">
      <div
        className="group relative aspect-[4/3] overflow-hidden rounded-2xl border border-line bg-sunken"
        tabIndex={count > 1 ? 0 : -1}
        onKeyDown={onKey}
        role="region"
        aria-roledescription="carousel"
        aria-label={`${title} — image ${index + 1} of ${count}`}
      >
        <AnimatePresence initial={false} mode="popLayout">
          <motion.div key={current} className="absolute inset-0" initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={reduce ? undefined : { opacity: 0 }} transition={{ duration: 0.25 }}>
            <AuctionImage src={current} alt={`${title}, image ${index + 1}`} eager className="h-full w-full" />
          </motion.div>
        </AnimatePresence>
        <button onClick={() => setZoom(true)} className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-surface/90 text-ink shadow-card hover:bg-surface" aria-label="View larger">
          <Expand className="h-4 w-4" aria-hidden />
        </button>
        {count > 1 && (
          <>
            <button onClick={() => go(-1)} className="absolute left-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-surface/90 text-ink shadow-card hover:bg-surface sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100" aria-label="Previous image">
              <ChevronLeft className="h-5 w-5" aria-hidden />
            </button>
            <button onClick={() => go(1)} className="absolute right-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-surface/90 text-ink shadow-card hover:bg-surface sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100" aria-label="Next image">
              <ChevronRight className="h-5 w-5" aria-hidden />
            </button>
            <span className="tabular absolute bottom-3 left-3 rounded-full bg-ink/70 px-2.5 py-1 text-xs font-medium text-canvas">
              {index + 1} / {count}
            </span>
          </>
        )}
      </div>
      {count > 1 && (
        <div className="flex gap-2.5 overflow-x-auto pb-1" role="tablist" aria-label="Choose image">
          {images.map((img, i) => (
            <button
              key={img.url + i}
              role="tab"
              aria-selected={i === index}
              aria-label={`Show image ${i + 1}`}
              onClick={() => setIndex(i)}
              className={cn('relative h-16 w-20 shrink-0 overflow-hidden rounded-lg border-2 transition-all sm:h-20 sm:w-24', i === index ? 'border-brand' : 'border-transparent opacity-70 hover:opacity-100')}
            >
              <AuctionImage src={img.url} alt="" className="h-full w-full" />
            </button>
          ))}
        </div>
      )}
      <Dialog open={zoom} onOpenChange={setZoom} title={title} className="max-w-5xl p-3 sm:p-4">
        <AuctionImage src={current} alt={`${title}, enlarged`} className="max-h-[78dvh] w-full rounded-xl object-contain" />
      </Dialog>
    </div>
  );
}
