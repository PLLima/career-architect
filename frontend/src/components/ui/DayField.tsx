import { checkDay, readDay } from '../../utils/applicationStatus';
import { DateField, type DateFieldProps } from './DateField';
import { DayCalendar } from './DayCalendar';

/** A day that has come, or none when it is not known. */
export function DayField(field: Omit<DateFieldProps, 'check' | 'placeholder'>) {
  return (
    <DateField
      {...field}
      check={(raw) => checkDay(raw)}
      placeholder="2026-09-30"
      read={readDay}
      calendar={(props) => <DayCalendar {...props} />}
    />
  );
}
