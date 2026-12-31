import { Link } from 'react-router';
import { LogoMark } from './Logo';

export function Footer() {
  return (
    <footer className="mt-24 border-t border-line">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <div className="flex items-center gap-2.5">
            <LogoMark className="h-7 w-7" />
            <span className="font-serif text-xl font-semibold">Lotwise</span>
          </div>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-ink-muted">
            A live auction house for remarkable things. Every bid is timed by our servers, protected from last-second sniping, and settled securely.
          </p>
        </div>
        <nav aria-label="Buy">
          <p className="eyebrow">Buy</p>
          <ul className="mt-3 space-y-2 text-sm">
            <li><Link className="text-ink-muted hover:text-ink" to="/auctions">Live auctions</Link></li>
            <li><Link className="text-ink-muted hover:text-ink" to="/auctions?status=upcoming">Upcoming</Link></li>
            <li><Link className="text-ink-muted hover:text-ink" to="/auctions?status=ended">Past results</Link></li>
          </ul>
        </nav>
        <nav aria-label="Sell">
          <p className="eyebrow">Sell</p>
          <ul className="mt-3 space-y-2 text-sm">
            <li><Link className="text-ink-muted hover:text-ink" to="/sell">List an item</Link></li>
            <li><Link className="text-ink-muted hover:text-ink" to="/dashboard/selling">Seller dashboard</Link></li>
            <li><Link className="text-ink-muted hover:text-ink" to="/#how-it-works">How it works</Link></li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-line">
        <p className="mx-auto max-w-7xl px-4 py-5 text-xs text-ink-subtle sm:px-6">Lotwise is a portfolio project. Prices are in Indian rupees. Demo payments move no real money.</p>
      </div>
    </footer>
  );
}
