import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import { POPOVER_CLASS } from '../../hooks/usePopover';
import { useDialog } from '../../hooks/useDialog';
import { FIRST_YEAR, LAST_YEAR, MONTH_NAMES, monthOf, readMonth } from '../../utils/entryChecks';
import { localIsoTime } from '../../utils/localTime';

const COLUMNS = 3;
const CELLS = 12;
const STEP_CLASS =
  'inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-secondary hover:bg-surface-elevated hover:text-text-primary disabled:cursor-default disabled:opacity-35';

interface MonthCalendarProps {
  /** What is chosen, e.g. "Choose the start date". */
  label: string;
  value: string;
  /** Earlier months cannot be chosen. */
  min?: string;
  onChoose: (month: string) => void;
  onClose: () => void;
  popoverRef: RefObject<HTMLDivElement | null>;
  style: CSSProperties;
}

/**
 * Twelve months of a year, or twelve years to go further. The arrow keys move through them,
 * Page Up and Page Down change the year.
 */
export function MonthCalendar({
  label,
  value,
  min = '',
  onChoose,
  onClose,
  popoverRef,
  style,
}: MonthCalendarProps) {
  const dialogRef = useDialog(onClose);
  const chosen = readMonth(value) ?? '';
  const today = localIsoTime().slice(0, 7);
  // One number for every month, or for every year, so that moving never minds the borders.
  const [isYears, setYears] = useState(false);
  const [active, setActive] = useState(() => {
    const [year, month] = (chosen || (min > today ? min : today)).split('-').map(Number);
    return year * CELLS + month - 1;
  });
  const activeRef = useRef<HTMLButtonElement | null>(null);

  const year = Math.floor(active / CELLS);
  const month = active % CELLS;
  const firstShown = Math.floor(isYears ? year / CELLS : active / CELLS) * CELLS;
  const step = isYears ? CELLS : 1;

  // After `useDialog`, which remembers where the focus was.
  useEffect(() => {
    activeRef.current?.focus();
  }, [active, isYears]);

  const moveTo = (next: number) =>
    setActive(Math.max(FIRST_YEAR * CELLS, Math.min(next, LAST_YEAR * CELLS + CELLS - 1)));

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const first = isYears ? firstShown * CELLS + month : firstShown;
    const targets: Record<string, number> = {
      ArrowLeft: active - step,
      ArrowRight: active + step,
      ArrowUp: active - step * COLUMNS,
      ArrowDown: active + step * COLUMNS,
      PageUp: active - step * CELLS,
      PageDown: active + step * CELLS,
      Home: first,
      End: first + step * (CELLS - 1),
    };
    if (event.key in targets) {
      event.preventDefault();
      moveTo(targets[event.key]);
    }
  };

  const cells = Array.from({ length: CELLS }, (_, offset) => {
    const cell = firstShown + offset;
    if (isYears) {
      return {
        name: String(cell),
        text: String(cell),
        at: cell * CELLS + month,
        isChosen: chosen.startsWith(`${cell}-`),
        isDisabled: cell < Math.max(FIRST_YEAR, Number(min.slice(0, 4))) || cell > LAST_YEAR,
      };
    }
    const ym = monthOf(year, offset + 1);
    return {
      name: `${MONTH_NAMES[offset]} ${year}`,
      text: MONTH_NAMES[offset].slice(0, 3),
      at: cell,
      isChosen: ym === chosen,
      isDisabled: ym < min,
    };
  });

  const choose = (at: number) => {
    if (isYears) {
      setActive(at);
      setYears(false);
    } else {
      onChoose(monthOf(year, (at % CELLS) + 1));
    }
  };

  const title = isYears ? `${firstShown} to ${firstShown + CELLS - 1}` : String(year);

  return (
    <div
      ref={(element) => {
        dialogRef.current = element;
        popoverRef.current = element;
      }}
      role="dialog"
      aria-label={label}
      style={style}
      className={`${POPOVER_CLASS} w-60 overflow-y-auto p-2`}
    >
      <div className="mb-1 flex items-center justify-between gap-1">
        <button
          type="button"
          aria-label={isYears ? 'Earlier years' : 'Previous year'}
          disabled={firstShown <= (isYears ? FIRST_YEAR : FIRST_YEAR * CELLS)}
          onClick={() => moveTo(active - step * CELLS)}
          className={STEP_CLASS}
        >
          <ChevronLeft aria-hidden="true" className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label={isYears ? `${title}, back to the months` : `${title}, choose another year`}
          onClick={() => setYears(!isYears)}
          className="h-8 cursor-pointer rounded-md px-3 font-semibold tabular-nums text-text-primary hover:bg-surface-elevated"
        >
          {title}
        </button>
        <button
          type="button"
          aria-label={isYears ? 'Later years' : 'Next year'}
          disabled={firstShown + CELLS > (isYears ? LAST_YEAR : LAST_YEAR * CELLS + CELLS - 1)}
          onClick={() => moveTo(active + step * CELLS)}
          className={STEP_CLASS}
        >
          <ChevronRight aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
      <div
        role="group"
        aria-label={isYears ? 'Years' : 'Months'}
        onKeyDown={handleKeyDown}
        className="grid grid-cols-3 gap-1"
      >
        {cells.map(({ name, text, at, isChosen, isDisabled }) => (
          <button
            key={name}
            ref={at === active ? activeRef : undefined}
            type="button"
            aria-label={name}
            aria-pressed={isChosen}
            // Still reachable, so that the arrow keys never lose their place.
            aria-disabled={isDisabled || undefined}
            tabIndex={at === active ? 0 : -1}
            onClick={() => !isDisabled && choose(at)}
            className={`h-9 rounded-md tabular-nums ${
              isDisabled
                ? 'cursor-not-allowed text-text-muted opacity-45'
                : isChosen
                  ? 'cursor-pointer bg-accent font-semibold text-white'
                  : 'cursor-pointer text-text-primary hover:bg-surface-elevated'
            }`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
