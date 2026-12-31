import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { formatINR } from '@/lib/money';
import { cn } from '@/lib/cn';

/** Price that counts up smoothly when it changes and briefly glows. Instant under reduced motion. */
export function AnimatedPrice({ value, className }: { value: number; className?: string }) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(value);
  const text = useTransform(mv, (v) => formatINR(Math.round(v / 100) * 100));
  const prev = useRef(value);
  const [flash, setFlash] = useState(0);

  useEffect(() => {
    if (prev.current === value) return;
    const rising = value > prev.current;
    prev.current = value;
    if (reduce) {
      mv.set(value);
      return;
    }
    const controls = animate(mv, value, { duration: 0.6, ease: [0.22, 1, 0.36, 1] });
    if (rising) setFlash((f) => f + 1);
    return () => controls.stop();
  }, [value, mv, reduce]);

  return (
    <span className={cn('tabular relative inline-block', className)}>
      <motion.span aria-hidden>{text}</motion.span>
      <span className="sr-only" aria-live="polite">
        {formatINR(value)}
      </span>
      {flash > 0 && !reduce && (
        <motion.span
          key={flash}
          aria-hidden
          className="pointer-events-none absolute -inset-x-2 -inset-y-1 rounded-lg bg-brand/15"
          initial={{ opacity: 1 }}
          animate={{ opacity: 0 }}
          transition={{ duration: 1.1, ease: 'easeOut' }}
        />
      )}
    </span>
  );
}
