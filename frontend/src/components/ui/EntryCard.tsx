import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { secondaryButtonClass } from './dialogButtons';
import { TONES, type Tone } from './tones';

interface EntryCardProps {
  /** Id of the title, for the buttons that belong to this entry. */
  titleId: string;
  title: string;
  /** Language of the title, when it is not that of the interface. */
  titleLang?: string;
  /** For cards under a heading of their own. */
  headingLevel?: 'h3' | 'h4';
  /** Color of the left edge. A pill or a word of the card says the same. */
  tone?: Tone;
  /** Initials or an icon in front of the title. It says nothing that the text does not say. */
  mark: ReactNode;
  /** The most important facts, in one line below the title. */
  facts?: ReactNode;
  /** The states, each of them a `Pill`. */
  pills?: ReactNode;
  /** One primary button, then the others. */
  actions?: ReactNode;
  /** What stands below, over the whole width. */
  children?: ReactNode;
}

/** An entry of a list: what it is, where it stands and what can be done with it. */
export function EntryCard({
  titleId,
  title,
  titleLang,
  headingLevel: Heading = 'h3',
  tone = 'neutral',
  mark,
  facts,
  pills,
  actions,
  children,
}: EntryCardProps) {
  return (
    <article
      aria-labelledby={titleId}
      className={`@container rounded-xl border border-l-4 border-border-subtle bg-surface-panel p-3.5 transition hover:border-y-accent/40 hover:border-r-accent/40 ${TONES[tone].edge}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 basis-60 gap-3">
          <span
            aria-hidden="true"
            className="hidden h-10 w-10 shrink-0 select-none items-center justify-center rounded-lg border border-border-subtle bg-surface-elevated text-xs font-semibold text-text-secondary @sm:flex"
          >
            {mark}
          </span>
          <div className="min-w-0 space-y-1.5">
            <Heading
              id={titleId}
              lang={titleLang}
              className="cursor-text select-text text-sm font-semibold leading-snug wrap-anywhere text-text-primary"
            >
              {title}
            </Heading>
            {facts && (
              <p className="flex cursor-text select-text flex-wrap items-center gap-x-3 gap-y-1 text-xs wrap-anywhere text-text-muted">
                {facts}
              </p>
            )}
            {pills && <div className="flex flex-wrap items-center gap-1.5">{pills}</div>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </article>
  );
}

/** Expands or folds away the details section of an `EntryCard`. */
export function DetailsButton({
  isExpanded,
  controls,
  describedBy,
  onToggle,
}: {
  isExpanded: boolean;
  controls: string;
  describedBy: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={isExpanded}
      aria-controls={isExpanded ? controls : undefined}
      aria-describedby={describedBy}
      onClick={onToggle}
      className={secondaryButtonClass}
    >
      Details
      <ChevronDown
        aria-hidden="true"
        className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${
          isExpanded ? 'rotate-180' : ''
        }`}
      />
    </button>
  );
}
