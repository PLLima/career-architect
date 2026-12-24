import { type DayRange, checkStepDay, readDay } from '../../utils/days';
import { DateField, type DateFieldProps } from './DateField';
import { DayCalendar } from './DayCalendar';

/** A day that has come, or none when it is not known; `range` is where it has to be. */
export function DayField({
  range = {},
  ...field
}: Omit<DateFieldProps, 'check' | 'placeholder'> & { range?: DayRange }) {
  return (
    <DateField
      {...field}
      check={(raw) => checkStepDay(raw, range)}
      placeholder="2026-09-30"
      read={readDay}
      calendar={(props) => <DayCalendar {...props} />}
    />
  );
}
