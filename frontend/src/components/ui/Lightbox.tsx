import { ImageOff, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { LightboxFrame } from './LightboxFrame';

interface LightboxProps {
  /** Names the dialog and the picture. */
  title: string;
  src: string;
  onClose: () => void;
}

/** What is there instead of a picture that cannot be loaded. */
export function PictureFailed() {
  return (
    <p role="alert" className="flex flex-col items-center gap-2 text-sm text-white">
      <ImageOff className="h-8 w-8 opacity-70" aria-hidden="true" />
      This image could not be loaded.
    </p>
  );
}

/** Turns while a picture is on its way. */
export function PictureLoading() {
  return (
    <Loader2 aria-hidden="true" className="absolute h-8 w-8 animate-spin text-white/80" />
  );
}

/**
 * Shows a picture as large as the window allows. Escape or a click outside the picture closes it.
 * A document is shown by `DocumentLightbox`, which has pages and can be read.
 */
export function Lightbox({ title, src, onClose }: LightboxProps) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');

  return (
    <LightboxFrame title={title} onClose={onClose}>
      <div
        data-testid="lightbox-stage"
        className="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-4"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            onClose();
          }
        }}
      >
        {status === 'failed' ? (
          <PictureFailed />
        ) : (
          <>
            {status === 'loading' && <PictureLoading />}
            <img
              src={src}
              alt={title}
              onLoad={() => setStatus('ready')}
              onError={() => setStatus('failed')}
              className={`max-h-full max-w-full rounded-lg bg-white object-contain shadow-2xl transition-opacity duration-200 ${
                status === 'ready' ? 'opacity-100' : 'opacity-0'
              }`}
            />
          </>
        )}
      </div>
    </LightboxFrame>
  );
}
