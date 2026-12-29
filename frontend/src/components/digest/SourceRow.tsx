import { ChevronDown, ChevronRight, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { DigestSource } from '../../api/digestTypes';
import { countOf } from '../../utils/countOf';
import { OpenLinkButton } from '../ui/OpenLinkButton';
import { ActionButton } from './ActionButton';
import { STATUS_LOOKS, WHY_LEFT_OUT, describeSource } from './digestMeta';

/** The service keeps so many of a list. */
const MOST_LEFT_OUT = 100;

/** The jobs of a wanted kind that are not shown, because somebody may miss one of them. */
function LeftOut({ source: { left_out: jobs }, titleId }: { source: DigestSource; titleId: string }) {
  const [isOpen, setOpen] = useState(false);
  const id = useId();
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  return (
    <div className="space-y-2">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={isOpen ? id : undefined}
        aria-describedby={titleId}
        onClick={() => setOpen(!isOpen)}
        className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-text-muted transition hover:text-text-primary"
      >
        <Chevron aria-hidden="true" className="h-3 w-3 shrink-0" />
        {countOf(jobs.length, 'job')} left out here
      </button>
      {isOpen && (
        // Reachable by keyboard, because a long list has to be scrolled.
        <div
          id={id}
          role="region"
          aria-label="Jobs left out"
          aria-describedby={titleId}
          tabIndex={0}
          className="max-h-80 space-y-1.5 overflow-y-auto border-l-2 border-border-subtle pl-3 text-xs"
        >
          <p className="cursor-text select-text leading-relaxed text-text-muted">
            These are of a kind you look for, but something else does not fit.
            {jobs.length >= MOST_LEFT_OUT && ` There can be more than these ${MOST_LEFT_OUT}.`}
          </p>
          <ul className="space-y-1.5">
            {jobs.map(({ title, url, why }, index) => (
              <li key={`${index} ${url}`} className="wrap-anywhere">
                {url ? (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-text-primary underline decoration-border-subtle underline-offset-2 hover:text-accent hover:decoration-current"
                  >
                    {title}
                  </a>
                ) : (
                  <span className="cursor-text select-text text-text-primary">{title}</span>
                )}
                <span className="block cursor-text select-text text-[11px] text-text-muted">
                  {WHY_LEFT_OUT[why]}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

interface SourceRowProps {
  source: DigestSource;
  isOn: boolean;
  /** Why its switch could not be stored. */
  problem: string | undefined;
  onSwitch: (isOn: boolean) => void;
  /** Only for a list that a person added. */
  onRemove?: () => void;
}

/** One list of jobs: whether it is read, what was found there last, and what was left out. */
export function SourceRow({ source, isOn, problem, onSwitch, onRemove }: SourceRowProps) {
  const id = useId();
  const boxId = useId();
  const statusId = useId();
  const { icon: Icon, tone } = STATUS_LOOKS[source.status];
  return (
    <li className="flex items-start gap-2.5 px-3.5 py-3">
      <input
        id={boxId}
        type="checkbox"
        checked={isOn}
        aria-describedby={statusId}
        onChange={(event) => onSwitch(event.target.checked)}
        className="mt-0.5 shrink-0 accent-accent"
      />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <label
            id={id}
            htmlFor={boxId}
            className="min-w-0 flex-1 basis-40 cursor-pointer text-xs font-medium wrap-anywhere text-text-primary"
          >
            {source.name}
          </label>
          <div className="flex flex-wrap items-center gap-2 sm:-mt-1">
            <OpenLinkButton href={source.url} label="Open List" subject={source.name} />
            {onRemove && (
              <ActionButton icon={Trash2} describedBy={id} onClick={onRemove}>
                Remove
              </ActionButton>
            )}
          </div>
        </div>
        <p
          id={statusId}
          className="flex cursor-text select-text gap-1.5 text-xs leading-relaxed wrap-anywhere text-text-secondary"
        >
          <Icon aria-hidden="true" className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${tone}`} />
          <span className="min-w-0">{describeSource(source)}</span>
        </p>
        {source.left_out.length > 0 && <LeftOut source={source} titleId={id} />}
        {problem && (
          <p role="alert" className="cursor-text select-text text-xs wrap-anywhere text-danger">
            {problem}
          </p>
        )}
      </div>
    </li>
  );
}
