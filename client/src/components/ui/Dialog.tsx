import * as RD from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

/** Accessible modal (focus trap, Esc, scroll lock) from Radix, styled with our tokens. */
export function Dialog({ open, onOpenChange, title, description, children, footer, className }: DialogProps) {
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="fixed inset-0 z-50 bg-[#0b0d0c]/50 backdrop-blur-[2px]" />
        <RD.Content
          className={cn(
            'fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-line bg-surface p-6 shadow-lift focus:outline-none',
            className,
          )}
        >
          <div className="mb-4 pr-8">
            <RD.Title className="font-serif text-2xl text-ink">{title}</RD.Title>
            {description ? <RD.Description className="mt-1.5 text-sm text-ink-muted">{description}</RD.Description> : <RD.Description className="sr-only">{title}</RD.Description>}
          </div>
          {children}
          {footer && <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{footer}</div>}
          <RD.Close className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-lg text-ink-subtle hover:bg-sunken hover:text-ink" aria-label="Close">
            <X className="h-4 w-4" />
          </RD.Close>
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}

/** Bottom sheet on mobile, side panel on desktop. */
export function Drawer({ open, onOpenChange, title, children, side = 'bottom', className }: Omit<DialogProps, 'footer' | 'description'> & { side?: 'bottom' | 'right' }) {
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="fixed inset-0 z-50 bg-[#0b0d0c]/50" />
        <RD.Content
          className={cn(
            'fixed z-50 overflow-y-auto border-line bg-surface shadow-lift focus:outline-none',
            side === 'bottom'
              ? 'inset-x-0 bottom-0 max-h-[88dvh] rounded-t-2xl border-t px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3'
              : 'inset-y-0 right-0 w-[min(400px,92vw)] border-l p-5',
            className,
          )}
        >
          {side === 'bottom' && <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line-strong" aria-hidden />}
          <div className="mb-4 flex items-center justify-between">
            <RD.Title className="font-serif text-xl">{title}</RD.Title>
            <RD.Close className="grid h-9 w-9 place-items-center rounded-lg text-ink-subtle hover:bg-sunken hover:text-ink" aria-label="Close">
              <X className="h-4 w-4" />
            </RD.Close>
          </div>
          <RD.Description className="sr-only">{title}</RD.Description>
          {children}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}
