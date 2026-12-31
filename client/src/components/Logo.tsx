import { Link } from 'react-router';

export function LogoMark({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" className="fill-brand" />
      <path d="M9 22.5h14M12.2 8.8l6.4 6.4m-8.6-4.2 4.2-4.2 4.6 4.6-4.2 4.2zm4.6 4.6 5.8 5.8" className="stroke-brand-ink" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2.5 rounded-lg" aria-label="Lotwise home">
      <LogoMark />
      <span className="font-serif text-[22px] font-semibold tracking-tight text-ink">Lotwise</span>
    </Link>
  );
}
