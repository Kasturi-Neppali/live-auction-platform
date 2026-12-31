import * as RD from '@radix-ui/react-dialog';
import { motion, useReducedMotion } from 'framer-motion';
import { Link } from 'react-router';
import { buttonClass } from '@/components/ui/Button';
import { formatINR } from '@/lib/money';

/** The winning moment: a calm seal that draws itself, then a single clear next step. */
export function WinDialog({ open, onOpenChange, title, amount, auctionId }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; amount: number; auctionId: string }) {
  const reduce = useReducedMotion();
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="fixed inset-0 z-50 bg-[#07100c]/60 backdrop-blur-[3px]" />
        <RD.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-line bg-surface p-8 text-center shadow-lift focus:outline-none">
          <div className="relative mx-auto h-28 w-28">
            {!reduce &&
              [0, 1].map((i) => (
                <motion.span
                  key={i}
                  className="absolute inset-0 rounded-full border border-brand"
                  initial={{ scale: 0.8, opacity: 0.6 }}
                  animate={{ scale: 1.6, opacity: 0 }}
                  transition={{ duration: 1.8, delay: 0.4 + i * 0.5, ease: 'easeOut' }}
                  aria-hidden
                />
              ))}
            <motion.svg viewBox="0 0 112 112" className="h-28 w-28" initial={reduce ? false : { scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 180, damping: 16 }} aria-hidden>
              <circle cx="56" cy="56" r="52" className="fill-brand" />
              <circle cx="56" cy="56" r="44" fill="none" className="stroke-brand-ink" strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="2 5" />
              <motion.path
                d="M36 57 L50 71 L77 42"
                fill="none"
                className="stroke-brand-ink"
                strokeWidth="6"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={reduce ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.6, delay: 0.35, ease: 'easeOut' }}
              />
            </motion.svg>
          </div>
          <p className="eyebrow mt-6">Hammer down</p>
          <RD.Title className="mt-2 font-serif text-3xl">You won</RD.Title>
          <RD.Description className="mt-2 text-sm text-ink-muted">
            <span className="text-ink">{title}</span> is yours for <span className="tabular font-semibold text-ink">{formatINR(amount)}</span>.
          </RD.Description>
          <div className="mt-7 flex flex-col gap-2">
            <Link to={`/checkout/${auctionId}`} className={buttonClass('primary', 'lg', 'w-full')}>
              Complete payment
            </Link>
            <RD.Close className={buttonClass('ghost', 'md', 'w-full')}>Later</RD.Close>
          </div>
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}
