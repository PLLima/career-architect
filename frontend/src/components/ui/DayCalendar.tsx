import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { readDay, today } from '../../utils/applicationStatus';
import { MONTH_NAMES } from '../../utils/entryChecks';
import { CalendarCell, CalendarFrame, type CalendarProps } from './CalendarFrame';

const WEEK = 7;
const DAY_MS = 86_400_000;
const FIRST_DAY = '2000-01-01';
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

// Days are counted in UTC, so that a change to summer time is never a day of 23 hours.
const shift = (day: string, days: number): string =>
  new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);

/** The same day of another month, or its last one: a month after January 31 is February 28. */
function shiftMonth(day: string, months: number): string {
  const [year, month, date] = day.split('-').map(Number);
  const last = new Date(Date.UTC(year, month + months, 0));
  return shift(last.toISOString().slice(0, 10), Math.min(date - last.getUTCDate(), 0));
}

/** 0 for Monday, 6 for Sunday. */
const weekdayOf = (day: string): number => (new Date(day).getUTCDay() + WEEK - 1) % WEEK;

/**
 * The days of a month up to today. The arrow keys move through them, Page Up and Page Down
 * change the month.
 */
export function DayCalendar({ label, value, onChoose, onClose, popoverRef, style }: CalendarProps) {
  const [latest] = useState(today);
  const chosen = readDay(value) ?? '';
  const [active, setActive] = useState(chosen && chosen <= latest ? chosen : latest);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  // After the frame, which remembers where the focus was.
  useEffect(() => {
    activeRef.current?.focus();
  }, [active]);

  const moveTo = (day: string) =>
    setActive(day < FIRST_DAY ? FIRST_DAY : day > latest ? latest : day);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const weekday = weekdayOf(active);
    const targets: Record<string, string> = {
      ArrowLeft: shift(active, -1),
      ArrowRight: shift(active, 1),
      ArrowUp: shift(active, -WEEK),
      ArrowDown: shift(active, WEEK),
      PageUp: shiftMonth(active, -1),
      PageDown: shiftMonth(active, 1),
      Home: shift(active, -weekday),
      End: shift(active, WEEK - 1 - weekday),
    };
    if (event.key in targets) {
      event.preventDefault();
      moveTo(targets[event.key]);
    }
  };

  const [year, month] = active.split('-').map(Number);
  const first = `${active.slice(0, 7)}-01`;
  const monthName = MONTH_NAMES[month - 1];
  const dayCount = new Date(Date.UTC(year, month, 0)).getUTCDate();

  return (
    <CalendarFrame
      label={label}
      onClose={onClose}
      popoverRef={popoverRef}
      style={style}
      previous={{
        label: 'Previous month',
        disabled: first <= FIRST_DAY,
        onClick: () => moveTo(shiftMonth(active, -1)),
      }}
      next={{
        label: 'Next month',
        disabled: first.slice(0, 7) >= latest.slice(0, 7),
        onClick: () => moveTo(shiftMonth(active, 1)),
      }}
      title={
        <p aria-live="polite" className="font-semibold tabular-nums text-text-primary">
          {monthName} {year}
        </p>
      }
      cellsLabel="Days"
      cellsClass="grid-cols-7"
      onKeyDown={handleKeyDown}
    >
      {WEEKDAYS.map((name) => (
        <span key={name} aria-hidden="true" className="text-center text-[11px] text-text-muted">
          {name}
        </span>
      ))}
      {Array.from({ length: dayCount }, (_, index) => {
        const day = shift(first, index);
        return (
          <CalendarCell
            key={day}
            name={`${monthName} ${index + 1}, ${year}`}
            text={String(index + 1)}
            isChosen={day === chosen}
            isDisabled={day > latest}
            activeRef={day === active ? activeRef : undefined}
            style={index === 0 ? { gridColumnStart: weekdayOf(first) + 1 } : undefined}
            onChoose={() => onChoose(day)}
          />
        );
      })}
    </CalendarFrame>
  );
}
