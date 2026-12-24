import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { FIRST_YEAR, LAST_YEAR, MONTH_NAMES, monthOf, readMonth } from '../../utils/entryChecks';
import { localIsoTime } from '../../utils/localTime';
import { CalendarCell, CalendarFrame, type CalendarProps } from './CalendarFrame';

const COLUMNS = 3;
const CELLS = 12;

interface MonthCalendarProps extends CalendarProps {
  /** Earlier months cannot be chosen. */
  min?: string;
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

  // After the frame, which remembers where the focus was.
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
    <CalendarFrame
      label={label}
      onClose={onClose}
      popoverRef={popoverRef}
      style={style}
      previous={{
        label: isYears ? 'Earlier years' : 'Previous year',
        disabled: firstShown <= (isYears ? FIRST_YEAR : FIRST_YEAR * CELLS),
        onClick: () => moveTo(active - step * CELLS),
      }}
      next={{
        label: isYears ? 'Later years' : 'Next year',
        disabled: firstShown + CELLS > (isYears ? LAST_YEAR : LAST_YEAR * CELLS + CELLS - 1),
        onClick: () => moveTo(active + step * CELLS),
      }}
      title={
        <button
          type="button"
          aria-label={isYears ? `${title}, back to the months` : `${title}, choose another year`}
          onClick={() => setYears(!isYears)}
          className="h-8 cursor-pointer rounded-md px-3 font-semibold tabular-nums text-text-primary hover:bg-surface-elevated"
        >
          {title}
        </button>
      }
      cellsLabel={isYears ? 'Years' : 'Months'}
      cellsClass="grid-cols-3"
      onKeyDown={handleKeyDown}
    >
      {cells.map(({ at, ...cell }) => (
        <CalendarCell
          key={cell.name}
          {...cell}
          activeRef={at === active ? activeRef : undefined}
          onChoose={() => choose(at)}
        />
      ))}
    </CalendarFrame>
  );
}
