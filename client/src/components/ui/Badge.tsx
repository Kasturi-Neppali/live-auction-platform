import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

type Tone = 'neutral' | 'brand' | 'urgent' | 'danger' | 'outline' | 'solid';

const tones: Record<Tone, string> = {
  neutral: 'bg-sunken text-ink-muted',
  brand: 'bg-brand-soft text-brand-text',
  urgent: 'bg-urgent-soft text-urgent',
  danger: 'bg-danger-soft text-danger',
  outline: 'border border-line-strong text-ink-muted',
  solid: 'bg-ink text-canvas',
};

export function Badge({ tone = 'neutral', className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap', tones[tone], className)} {...props} />;
}
