import { splitDuration } from '@/lib/clock';
import { cn } from '@/lib/cn';
import { useServerNow } from '@/lib/hooks';

export type Urgency = 'calm' | 'soon' | 'final';

export function urgencyFor(msLeft: number): Urgency {
  if (msLeft <= 60_000) return 'final';
  if (msLeft <= 60 * 60_000) return 'soon';
  return 'calm';
}

/** Server-clock countdown. Amber is reserved for the last hour; the final minute gets a calm "breathing" ring. */
export function Countdown({ endTime, className, compact = false, prefix }: { endTime: string; className?: string; compact?: boolean; prefix?: string }) {
  const now = useServerNow();
  const left = new Date(endTime).getTime() - now;
  const { days, hours, minutes, seconds, totalSeconds } = splitDuration(left);
  const u = urgencyFor(left);
  const tone = u === 'calm' ? 'text-ink' : 'text-urgent';
  const label = totalSeconds <= 0 ? 'Closing' : `${days > 0 ? `${days} days ` : ''}${hours} hours ${minutes} minutes ${seconds} seconds remaining`;

  if (compact) {
    const text = totalSeconds <= 0 ? 'Closing…' : days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${pad(minutes)}m` : `${minutes}m ${pad(seconds)}s`;
    return (
      <span className={cn('tabular font-medium', tone, className)} aria-label={label}>
        {prefix}
        {text}
      </span>
    );
  }

  const parts = days > 0 ? [[days, 'd'], [hours, 'h'], [minutes, 'm']] : [[hours, 'h'], [minutes, 'm'], [seconds, 's']];
  return (
    <span className={cn('tabular inline-flex items-baseline gap-1.5', tone, className)} role="timer" aria-label={label} aria-live="off">
      {totalSeconds <= 0 ? (
        <span className="font-medium">Closing…</span>
      ) : (
        parts.map(([v, unit]) => (
          <span key={unit as string} className="inline-flex items-baseline">
            <span className="font-semibold">{pad(v as number)}</span>
            <span className="ml-0.5 text-[0.7em] font-medium opacity-70">{unit}</span>
          </span>
        ))
      )}
    </span>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');
