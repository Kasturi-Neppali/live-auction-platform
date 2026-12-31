import { ImageOff } from 'lucide-react';
import { useState } from 'react';
import { resolveAssetUrl } from '@/lib/api';
import { cn } from '@/lib/cn';

/** Image with a graceful, on-brand fallback if the file is missing. */
export function AuctionImage({ src, alt, className, eager, sizes }: { src: string | null | undefined; alt: string; className?: string; eager?: boolean; sizes?: string }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  if (!src || failed) {
    return (
      <div className={cn('grid place-items-center bg-sunken text-ink-subtle', className)} role="img" aria-label={`${alt} (image unavailable)`}>
        <ImageOff className="h-6 w-6" aria-hidden />
      </div>
    );
  }
  return (
    <img
      src={resolveAssetUrl(src)}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      sizes={sizes}
      onError={() => setFailed(true)}
      onLoad={() => setLoaded(true)}
      className={cn('bg-sunken object-cover transition-opacity duration-300', loaded ? 'opacity-100' : 'opacity-0', className)}
    />
  );
}
