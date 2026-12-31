import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { cn } from '@/lib/cn';

type ToastTone = 'success' | 'error' | 'info' | 'urgent';
interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  body?: string;
}

let items: ToastItem[] = [];
let nextId = 1;
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());

export function toast(title: string, opts: { tone?: ToastTone; body?: string; durationMs?: number } = {}) {
  const id = nextId++;
  items = [...items.slice(-3), { id, tone: opts.tone ?? 'info', title, body: opts.body }];
  emit();
  setTimeout(() => dismiss(id), opts.durationMs ?? 4500);
}
export function dismiss(id: number) {
  items = items.filter((t) => t.id !== id);
  emit();
}

const icons = { success: CheckCircle2, error: TriangleAlert, info: Info, urgent: TriangleAlert };
const toneClass = { success: 'text-brand-text', error: 'text-danger', info: 'text-ink-muted', urgent: 'text-urgent' };

export function Toaster() {
  const list = useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => items,
  );
  return (
    <div aria-live="polite" aria-atomic="false" className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-3 sm:inset-x-auto sm:right-4 sm:top-4 sm:items-end">
      <AnimatePresence initial={false}>
        {list.map((t) => {
          const Icon = icons[t.tone];
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              transition={{ duration: 0.18 }}
              role={t.tone === 'error' ? 'alert' : 'status'}
              className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-line bg-surface p-3.5 shadow-lift"
            >
              <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', toneClass[t.tone])} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">{t.title}</p>
                {t.body && <p className="mt-0.5 text-[13px] text-ink-muted">{t.body}</p>}
              </div>
              <button onClick={() => dismiss(t.id)} className="rounded-md p-1 text-ink-subtle hover:bg-sunken hover:text-ink" aria-label="Dismiss notification">
                <X className="h-4 w-4" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
