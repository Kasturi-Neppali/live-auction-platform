import { recordHeaderSample } from './clock';
import type { User } from './types';

export const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: { reason?: string; minNextBid?: number; fields?: { path: string; message: string }[] } & Record<string, unknown>,
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
const tokenListeners = new Set<(t: string | null) => void>();

export const getAccessToken = () => accessToken;
export function setAccessToken(token: string | null) {
  accessToken = token;
  tokenListeners.forEach((l) => l(token));
}
export function onTokenChange(fn: (t: string | null) => void) {
  tokenListeners.add(fn);
  return () => tokenListeners.delete(fn);
}

export interface SessionResponse {
  accessToken: string;
  expiresIn: number;
  user: User;
}

let refreshing: Promise<SessionResponse | null> | null = null;
let sessionListener: ((s: SessionResponse | null) => void) | null = null;
export const onSessionRefreshed = (fn: (s: SessionResponse | null) => void) => (sessionListener = fn);

/** Single-flight refresh: concurrent 401s share one rotation instead of racing (and tripping reuse detection). */
export function refreshSession(): Promise<SessionResponse | null> {
  if (!refreshing) {
    refreshing = fetch(`${API_URL}/api/auth/refresh`, { method: 'POST', credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as SessionResponse;
      })
      .catch(() => null)
      .then((session) => {
        setAccessToken(session?.accessToken ?? null);
        sessionListener?.(session);
        return session;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

export const resolveAssetUrl = (url: string | null | undefined) => (url && url.startsWith('/') ? `${API_URL}${url}` : (url ?? ''));

interface Options {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Internal: do not attempt a refresh-and-retry. */
  noRetry?: boolean;
}

export async function api<T>(path: string, opts: Options = {}): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
  const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
  if (opts.body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  let res: Response;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
      credentials: 'include',
      signal: opts.signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your connection and try again.');
  }
  const serverTime = Number(res.headers.get('X-Server-Time'));
  if (serverTime) recordHeaderSample(serverTime, Date.now());

  if (res.status === 401 && accessToken && !opts.noRetry) {
    const session = await refreshSession();
    if (session) return api<T>(path, { ...opts, noRetry: true });
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = (data as { error?: { code?: string; message?: string; details?: ApiError['details'] } } | null)?.error;
    throw new ApiError(res.status, e?.code ?? 'HTTP_ERROR', e?.message ?? `Request failed (${res.status})`, e?.details);
  }
  return data as T;
}

export const newIdempotencyKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

/** Friendly copy for typed bid rejections. */
export function bidErrorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Something went wrong. Please try again.';
  switch (err.details?.reason) {
    case 'BID_TOO_LOW':
      return 'Someone bid first — the minimum has gone up.';
    case 'ALREADY_LEADING':
      return "You're already the highest bidder.";
    case 'AUCTION_ENDED':
      return 'This auction has ended.';
    case 'AUCTION_NOT_STARTED':
      return 'Bidding has not opened yet.';
    case 'OWN_AUCTION':
      return 'You cannot bid on your own listing.';
    case 'MAX_TOO_LOW':
      return 'Your maximum must be at least the next minimum bid.';
    case 'MAX_NOT_INCREASED':
      return 'Your new maximum must be higher than your current one.';
    case 'ACCOUNT_SUSPENDED':
      return 'Your account is suspended.';
    default:
      return err.message;
  }
}
