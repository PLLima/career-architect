import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { README_IMAGE_HOSTS, renderReadmePreview } from '../../utils/readmePreview';
import { togglePillClass } from '../ui/togglePill';

interface ReadmePreviewProps {
  markdown: string;
  locale: string;
}

/**
 * The README rendered roughly as GitHub shows it. Badges stay text until the
 * user loads them, since loading tells their site the computer's address.
 */
export function ReadmePreview({ markdown, locale }: ReadmePreviewProps) {
  const [loadImages, setLoadImages] = useState(false);
  const preview = useMemo(() => renderReadmePreview(markdown, loadImages), [markdown, loadImages]);
  const bodyRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    bodyRef.current?.replaceChildren(
      ...preview.nodes.map((node) => document.importNode(node, true)),
    );
  }, [preview]);

  const hosts = README_IMAGE_HOSTS.join(', ');
  return (
    <div className="space-y-2">
      {preview.loadableImages > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="cursor-text select-text text-[11px] text-text-muted">
            {loadImages
              ? `Badges are loaded from ${hosts}.`
              : `Badges show as text: loading them lets ${hosts} see your address.`}
          </p>
          <button
            type="button"
            aria-pressed={loadImages}
            onClick={() => setLoadImages((on) => !on)}
            className={togglePillClass(loadImages)}
          >
            Load badges
          </button>
        </div>
      )}
      <div
        ref={bodyRef}
        role="region"
        aria-label="README preview"
        tabIndex={0}
        lang={locale}
        className="readme-preview max-h-[32rem] cursor-text select-text overflow-auto rounded-xl border border-border-subtle bg-surface-base px-5 py-4"
      />
      {preview.otherImages > 0 && (
        <p className="cursor-text select-text text-[11px] text-text-muted">
          {preview.otherImages === 1
            ? 'One image from another site shows its text only.'
            : `${preview.otherImages} images from other sites show their text only.`}
        </p>
      )}
    </div>
  );
}
