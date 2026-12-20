import { Copy, ImagePlus, Link2 } from 'lucide-react';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import { compactLinkLabel } from '../../utils/displayLinks';
import type { MediaIdea } from '../../utils/linkedinMedia';
import { OpenLinkButton } from '../ui/OpenLinkButton';
import { copyButtonClass } from './syncStyles';

/** Links and pictures worth adding to a LinkedIn entry or post. */
export function MediaIdeas({ ideas, title }: { ideas: MediaIdea[]; title: string }) {
  const { copiedKey, failedKey, copy } = useCopyFeedback();
  if (ideas.length === 0) {
    return null;
  }
  return (
    <div className="rounded-lg border border-border-subtle bg-surface-base px-2.5 py-2">
      <p className="text-[11px] font-semibold text-text-secondary">{title}</p>
      <ul className="mt-1 space-y-1">
        {ideas.map(({ text, url }) => (
          <li
            key={`${text}${url ?? ''}`}
            className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-text-primary"
          >
            {url ? (
              <Link2 className="h-3.5 w-3.5 shrink-0 text-accent" />
            ) : (
              <ImagePlus className="h-3.5 w-3.5 shrink-0 text-text-muted" />
            )}
            <span className="cursor-text select-text">
              {text}
              {url && <span className="text-text-muted"> ({compactLinkLabel(url)})</span>}
            </span>
            {url && (
              <span className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label={`Copy link: ${compactLinkLabel(url)}`}
                  onClick={() => void copy(url, url)}
                  className={copyButtonClass}
                >
                  <Copy className="h-3 w-3" />
                  {copiedKey === url ? 'Copied' : failedKey === url ? 'Copy failed' : 'Copy link'}
                </button>
                <OpenLinkButton href={url} label="Open" subject={compactLinkLabel(url)} />
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
