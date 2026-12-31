import * as RT from '@radix-ui/react-tabs';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export const Tabs = RT.Root;
export const TabsContent = ({ className, ...p }: RT.TabsContentProps) => <RT.Content className={cn('mt-6 focus-visible:outline-none', className)} {...p} />;

export function TabsList({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <RT.List className={cn('scrollbar-thin -mx-1 flex gap-1 overflow-x-auto border-b border-line px-1', className)} aria-label="Sections">
      {children}
    </RT.List>
  );
}

export function TabsTrigger({ value, children, count }: { value: string; children: ReactNode; count?: number }) {
  return (
    <RT.Trigger
      value={value}
      className="relative -mb-px flex items-center gap-2 whitespace-nowrap border-b-2 border-transparent px-3 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:text-ink data-[state=active]:border-brand data-[state=active]:text-ink"
    >
      {children}
      {count !== undefined && <span className="tabular rounded-full bg-sunken px-1.5 text-xs text-ink-muted">{count}</span>}
    </RT.Trigger>
  );
}
