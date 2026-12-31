/**
 * Server-clock synchronisation. The server decides when auctions end; clients only display.
 * offset = serverTime - (requestStart + rtt/2). The sample with the smallest round-trip wins
 * because it has the tightest error bound.
 */
let offsetMs = 0;
let bestRtt = Number.POSITIVE_INFINITY;
const listeners = new Set<() => void>();

export function recordSample(serverEpochMs: number, sentAt: number, receivedAt: number) {
  const rtt = receivedAt - sentAt;
  if (!Number.isFinite(serverEpochMs) || rtt < 0) return;
  // Prefer low-latency samples, but let fresh samples replace stale ones if within 2x.
  if (rtt <= bestRtt * 2) {
    offsetMs = serverEpochMs - (sentAt + rtt / 2);
    bestRtt = Math.min(bestRtt, rtt);
    listeners.forEach((l) => l());
  }
}

/** Coarse sample from a response header (no RTT info): only used before a precise sync exists. */
export function recordHeaderSample(serverEpochMs: number, receivedAt: number) {
  if (bestRtt === Number.POSITIVE_INFINITY && Number.isFinite(serverEpochMs)) offsetMs = serverEpochMs - receivedAt;
}

export const serverNow = () => Date.now() + offsetMs;
export const clockOffset = () => offsetMs;

export function onClockChange(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function resetClock() {
  offsetMs = 0;
  bestRtt = Number.POSITIVE_INFINITY;
}

export async function syncClock(fetchTime: () => Promise<number>, samples = 3) {
  for (let i = 0; i < samples; i += 1) {
    const sentAt = Date.now();
    try {
      const server = await fetchTime();
      recordSample(server, sentAt, Date.now());
    } catch {
      /* offline: keep the previous offset */
    }
  }
}

/** Splits a remaining duration into display parts. */
export function splitDuration(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return { days: Math.floor(total / 86_400), hours: Math.floor((total % 86_400) / 3600), minutes: Math.floor((total % 3600) / 60), seconds: total % 60, totalSeconds: total };
}

export function formatRemaining(ms: number): string {
  const { days, hours, minutes, seconds, totalSeconds } = splitDuration(ms);
  if (totalSeconds <= 0) return '0s';
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  return `${seconds}s`;
}
