import { Link } from 'react-router';
import { PageContainer } from '@/components/Layout';
import { buttonClass } from '@/components/ui/Button';
import { useDocumentTitle } from '@/lib/hooks';

export default function NotFoundPage({ what = 'page' }: { what?: string }) {
  useDocumentTitle('Not found');
  return (
    <PageContainer className="grid min-h-[60vh] place-items-center text-center">
      <div>
        <p className="tabular font-serif text-7xl text-line-strong">404</p>
        <h1 className="mt-4 text-3xl">This {what} isn't here</h1>
        <p className="mt-2 text-ink-muted">It may have been removed, or the link is mistyped.</p>
        <div className="mt-6 flex justify-center gap-2">
          <Link to="/auctions" className={buttonClass('primary')}>Browse auctions</Link>
          <Link to="/" className={buttonClass('outline')}>Go home</Link>
        </div>
      </div>
    </PageContainer>
  );
}
