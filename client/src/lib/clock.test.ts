import { afterEach, describe, expect, it, vi } from 'vitest';
import { urgencyFor } from '@/components/Countdown';
import { clockOffset, formatRemaining, recordHeaderSample, recordSample, resetClock, splitDuration } from './clock';

afterEach(() => resetClock());

describe('server clock sync', () => {
  it('estimates the offset from the midpoint of the round trip', () => {
    // Sent at t=1000, received at t=1100 (RTT 100 ms); server said 6050 => server is 5000 ms ahead.
    recordSample(6050, 1000, 1100);
    expect(clockOffset()).toBe(5000);
  });

  it('ignores a much slower sample once a precise one exists', () => {
    recordSample(6050, 1000, 1100);
    recordSample(99_999, 2000, 3000); // RTT 1000 ms > 2x best: too imprecise to trust
    expect(clockOffset()).toBe(5000);
  });

  it('uses header samples only until a precise sync has happened', () => {
    recordHeaderSample(10_000, 9_000);
    expect(clockOffset()).toBe(1000);
    recordSample(6050, 1000, 1100);
    recordHeaderSample(50_000, 9_000);
    expect(clockOffset()).toBe(5000);
  });

  it('serverNow follows the measured offset', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    recordSample(1_000_000 + 30_000, 1_000_000, 1_000_000);
    const { serverNow } = await import('./clock');
    expect(serverNow()).toBe(1_030_000);
    vi.useRealTimers();
  });
});

describe('countdown formatting', () => {
  it('splits durations and clamps negatives to zero', () => {
    expect(splitDuration(90_061_000)).toMatchObject({ days: 1, hours: 1, minutes: 1, seconds: 1 });
    expect(splitDuration(-5000).totalSeconds).toBe(0);
  });

  it('formats remaining time at each scale', () => {
    expect(formatRemaining(2 * 86_400_000 + 3 * 3_600_000)).toBe('2d 3h');
    expect(formatRemaining(3_600_000 + 5 * 60_000)).toBe('1h 05m');
    expect(formatRemaining(3 * 60_000 + 4_000)).toBe('3m 04s');
    expect(formatRemaining(9_000)).toBe('9s');
    expect(formatRemaining(0)).toBe('0s');
  });

  it('reserves urgency for the last hour and the final minute', () => {
    expect(urgencyFor(2 * 3_600_000)).toBe('calm');
    expect(urgencyFor(30 * 60_000)).toBe('soon');
    expect(urgencyFor(45_000)).toBe('final');
  });
});
