import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './Button';

export function Pagination({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  const windowed = Array.from({ length: pages }, (_, i) => i + 1).filter((p) => p === 1 || p === pages || Math.abs(p - page) <= 1);
  return (
    <nav className="flex items-center justify-center gap-1" aria-label="Pagination">
      <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)} leftIcon={<ChevronLeft className="h-4 w-4" aria-hidden />}>
        Previous
      </Button>
      {windowed.map((p, i) => (
        <span key={p} className="flex items-center">
          {i > 0 && windowed[i - 1] !== p - 1 && <span className="px-1 text-ink-subtle">…</span>}
          <Button variant={p === page ? 'secondary' : 'ghost'} size="sm" className="tabular min-w-8" aria-current={p === page ? 'page' : undefined} onClick={() => onPage(p)}>
            {p}
          </Button>
        </span>
      ))}
      <Button variant="ghost" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next <ChevronRight className="h-4 w-4" aria-hidden />
      </Button>
    </nav>
  );
}
