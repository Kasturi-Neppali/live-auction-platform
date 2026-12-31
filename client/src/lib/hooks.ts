import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from './api';
import { onClockChange, serverNow } from './clock';
import type { Category, PublicConfig } from './types';

export function useConfig() {
  return useQuery({ queryKey: ['config'], queryFn: () => api<PublicConfig>('/meta/config'), staleTime: Infinity });
}

export function useCategories() {
  return useQuery({ queryKey: ['categories'], queryFn: () => api<{ categories: Category[] }>('/categories'), staleTime: 60_000, select: (d) => d.categories });
}

/** Ticks with the server clock. One shared interval for the whole app. */
const tickSubs = new Set<() => void>();
let tickNow = serverNow();
let tickTimer: ReturnType<typeof setInterval> | null = null;
function subscribeTick(cb: () => void) {
  tickSubs.add(cb);
  if (!tickTimer) {
    tickTimer = setInterval(() => {
      tickNow = serverNow();
      tickSubs.forEach((s) => s());
    }, 250);
  }
  const off = onClockChange(() => {
    tickNow = serverNow();
    cb();
  });
  return () => {
    tickSubs.delete(cb);
    off();
    if (tickSubs.size === 0 && tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  };
}
export function useServerNow(): number {
  return useSyncExternalStore(subscribeTick, () => tickNow);
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useDocumentTitle(title: string | undefined) {
  useEffect(() => {
    if (title) document.title = `${title} · Lotwise`;
  }, [title]);
}

export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
  );
}
