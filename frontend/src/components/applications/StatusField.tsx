import {
  STATUS_KEYS,
  type StatusKey,
  statusLabel,
  statusOf,
} from '../../utils/applicationStatus';
import { ChosenField } from '../ui/ChosenField';
import { SelectMenu } from '../ui/SelectMenu';

const OPTIONS = STATUS_KEYS.map((value) => ({ value, label: statusLabel(statusOf(value)) }));

interface StatusFieldProps {
  label: string;
  /** Anything that is not a status counts as not chosen yet. */
  value: string;
  /** A status that cannot be chosen, because the application has it already. */
  except?: StatusKey;
  onChange: (value: StatusKey) => void;
}

/** One of all the statuses an application can have, which has to be chosen. */
export function StatusField({ label, value, except, onChange }: StatusFieldProps) {
  const chosen = STATUS_KEYS.find((key) => key === value) ?? '';
  return (
    <ChosenField label={label} value={chosen} error={chosen ? undefined : 'Choose a status.'}>
      {({ describedBy, ...list }) => (
        <SelectMenu<StatusKey | ''>
          {...list}
          ariaLabel={label}
          ariaDescribedBy={describedBy}
          value={chosen}
          placeholder="Choose a status"
          onChange={(next) => next && onChange(next)}
          options={OPTIONS.filter((option) => option.value !== except)}
        />
      )}
    </ChosenField>
  );
}
