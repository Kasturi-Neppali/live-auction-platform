import { Star } from 'lucide-react';
import { cn } from '@/lib/cn';

export function Stars({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-0.5', className)} role="img" aria-label={`${value.toFixed(1)} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={cn('h-3.5 w-3.5', i <= Math.round(value) ? 'fill-urgent-fill text-urgent-fill' : 'text-line-strong')} aria-hidden />
      ))}
    </span>
  );
}

export function StarInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          type="button"
          role="radio"
          aria-checked={value === i}
          aria-label={`${i} star${i > 1 ? 's' : ''}`}
          onClick={() => onChange(i)}
          className="rounded-md p-1 hover:bg-sunken"
        >
          <Star className={cn('h-7 w-7 transition-colors', i <= value ? 'fill-urgent-fill text-urgent-fill' : 'text-line-strong')} aria-hidden />
        </button>
      ))}
    </div>
  );
}
