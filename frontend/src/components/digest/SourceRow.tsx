import {
  ChevronDown,
  ChevronRight,
  Factory,
  MapPin,
  RotateCw,
  Tag,
  Target,
  Trash2,
} from 'lucide-react';
import { useId, useState } from 'react';
import type { DigestSource } from '../../api/digestTypes';
import { countOf } from '../../utils/countOf';
import { Fact } from '../ui/Fact';
import { OpenLinkButton } from '../ui/OpenLinkButton';
import { Pill } from '../ui/Pill';
import { ActionButton } from './ActionButton';
import { someOf } from './digestMeta';
import {
  STATUS_LOOKS,
  WHY_LEFT_OUT,
  describeCountries,
  describeSource,
  hasProblem,
} from './sourceMeta';

/** The service keeps so many of a list. */
const MOST_LEFT_OUT = 25;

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

export interface SourceRowProps {
  source: DigestSource;
  isOn: boolean;
  /** The name of its sector, where lists of several are mixed. */
  sector?: string;
  /** Whether it says that it fits, where others do not. */
  showsFit: boolean;
  /** Why its switch could not be stored, or it could not be read again. */
  problem: string | undefined;
  isChecking: boolean;
  onSwitch: (isOn: boolean) => void;
  onCheck: () => void;
  /** Only for a list that a person added. */
  onRemove?: () => void;
}

/** One list of jobs: whether it is read, what was found there last, and what was left out. */
export function SourceRow({
  source,
  isOn,
  sector,
  showsFit,
  problem,
  isChecking,
  onSwitch,
  onCheck,
  onRemove,
}: SourceRowProps) {
  const id = useId();
  const boxId = useId();
  const statusId = useId();
  const { icon: Icon, tone } = STATUS_LOOKS[source.status];
  const countries = describeCountries(source);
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
          <div className="flex min-w-0 flex-1 basis-52 flex-wrap items-center gap-x-2 gap-y-1">
            <label
              id={id}
              htmlFor={boxId}
              className="min-w-0 cursor-pointer text-xs font-semibold wrap-anywhere text-text-primary"
            >
              {source.name}
            </label>
            {showsFit && source.is_wanted && (
              <Pill icon={Target} tone="accent">
                Fits what you look for
              </Pill>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasProblem(source) && (
              <ActionButton
                icon={RotateCw}
                describedBy={id}
                isOff={isChecking}
                onClick={onCheck}
              >
                {isChecking ? 'Checking...' : 'Check Again'}
              </ActionButton>
            )}
            <OpenLinkButton href={source.url} label="Open List" subject={source.name} />
            {onRemove && (
              <ActionButton icon={Trash2} describedBy={id} onClick={onRemove}>
                Remove
              </ActionButton>
            )}
          </div>
        </div>
        {(sector || countries || source.fields.length > 0) && (
          <p className="flex cursor-text select-text flex-wrap items-center gap-x-3 gap-y-1 text-[11px] wrap-anywhere text-text-muted">
            {sector && <Fact icon={Factory}>{sector}</Fact>}
            {countries && <Fact icon={MapPin}>{countries}</Fact>}
            {source.fields.length > 0 && <Fact icon={Tag}>{someOf(source.fields)}</Fact>}
          </p>
        )}
        <p
          id={statusId}
          className="flex cursor-text select-text gap-1.5 text-xs leading-relaxed wrap-anywhere text-text-secondary"
        >
          <Icon aria-hidden="true" className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${tone}`} />
          <span className="min-w-0">{describeSource(source)}</span>
        </p>
        {source.credit && (
          <p className="cursor-text select-text text-[11px] wrap-anywhere text-text-muted">
            {source.credit}
          </p>
        )}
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
