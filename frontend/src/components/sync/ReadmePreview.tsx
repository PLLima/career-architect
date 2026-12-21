import { useLayoutEffect, useRef } from 'react';
import { SYNCED_SCROLL } from '../../hooks/useSyncedScroll';
import type { ReadmePreview as RenderedReadme } from '../../utils/readmePreview';

interface ReadmePreviewProps {
  /** From `renderReadmePreview`. */
  readme: RenderedReadme;
  label: string;
  /** The README's language, when known. */
  lang?: string;
  className?: string;
}

/** A README rendered roughly as GitHub shows it. */
export function ReadmePreview({ readme, label, lang, className = '' }: ReadmePreviewProps) {
  const bodyRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    bodyRef.current?.replaceChildren(
      ...readme.nodes.map((node) => document.importNode(node, true)),
    );
  }, [readme]);

  return (
    <>
      <div
        {...SYNCED_SCROLL}
        ref={bodyRef}
        role="region"
        aria-label={label}
        tabIndex={0}
        lang={lang}
        className={`readme-preview cursor-text select-text overflow-auto rounded-xl border border-border-subtle bg-surface-base px-5 py-4 ${className}`}
      />
      {readme.otherImages > 0 && (
        <p className="cursor-text select-text text-[11px] text-text-muted">
          {readme.otherImages === 1
            ? 'One image from another site shows its text only.'
            : `${readme.otherImages} images from other sites show their text only.`}
        </p>
      )}
    </>
  );
}
