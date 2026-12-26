import type { StatusStep } from '../../api/applicationTypes';
import {
  STATUS_KEYS,
  type StatusKey,
  statusLabel,
  statusOf,
} from '../../utils/applicationStatus';
import { ChosenField } from '../ui/ChosenField';
import { SelectMenu } from '../ui/SelectMenu';

interface StatusFieldProps {
  label: string;
  /** Anything that is not a status counts as not chosen yet. */
  value: string;
  /** A status that cannot be chosen, because the application has it already. */
  except?: StatusKey;
  /** The steps before it, which some statuses are named after. */
  before: readonly StatusStep[];
  onChange: (value: StatusKey) => void;
}

/** One of all the statuses an application can have, which has to be chosen. */
export function StatusField({ label, value, except, before, onChange }: StatusFieldProps) {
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
          options={STATUS_KEYS.filter((key) => key !== except).map((key) => ({
            value: key,
            label: statusLabel(statusOf(key), before),
          }))}
        />
      )}
    </ChosenField>
  );
}
