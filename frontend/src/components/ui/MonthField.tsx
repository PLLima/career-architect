import { readMonth } from '../../utils/entryChecks';
import { DateField, type DateFieldProps } from './DateField';
import { MonthCalendar } from './MonthCalendar';

interface MonthFieldProps extends DateFieldProps {
  /** Earlier months are not offered. */
  min?: string;
}

/** A month, such as the start of an experience. */
export function MonthField({ min, placeholder = '2025-09', ...field }: MonthFieldProps) {
  return (
    <DateField
      {...field}
      placeholder={placeholder}
      read={readMonth}
      calendar={(props) => <MonthCalendar {...props} min={min} />}
    />
  );
}
