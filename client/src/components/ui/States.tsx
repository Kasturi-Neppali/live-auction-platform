import type { ReactNode } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Button } from './Button';

export function EmptyState({ icon, title, body, action, className }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-[var(--radius-card)] border border-dashed border-line-strong px-6 py-14 text-center', className)}>
      {icon && <div className="mb-4 grid h-12 w-12 place-items-center rounded-full bg-sunken text-ink-muted">{icon}</div>}
      <h3 className="font-serif text-xl text-ink">{title}</h3>
      {body && <p className="mt-2 max-w-sm text-sm text-ink-muted">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = 'Something went wrong', error, onRetry, className }: { title?: string; error?: unknown; onRetry?: () => void; className?: string }) {
  const message = error instanceof Error ? error.message : 'Please try again in a moment.';
  return (
    <div role="alert" className={cn('flex flex-col items-center justify-center rounded-[var(--radius-card)] border border-line bg-surface px-6 py-12 text-center', className)}>
      <div className="mb-4 grid h-12 w-12 place-items-center rounded-full bg-danger-soft text-danger">
        <AlertTriangle className="h-5 w-5" aria-hidden />
      </div>
      <h3 className="font-serif text-xl">{title}</h3>
      <p className="mt-2 max-w-sm text-sm text-ink-muted">{message}</p>
      {onRetry && (
        <Button variant="outline" className="mt-5" onClick={onRetry} leftIcon={<RotateCw className="h-4 w-4" aria-hidden />}>
          Try again
        </Button>
      )}
    </div>
  );
}
