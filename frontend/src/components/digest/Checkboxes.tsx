import { choiceCardClass } from '../ui/choiceCard';

export interface CheckOption {
  value: string;
  label: string;
  detail?: string;
}

interface CheckboxesProps {
  options: readonly CheckOption[];
  chosen: readonly string[];
  /** A few answers stand side by side, and more of them below each other. */
  look?: 'cards' | 'rows';
  onChange: (chosen: string[]) => void;
}

/** Answers of which any number can be right. */
export function Checkboxes({ options, chosen, look = 'rows', onChange }: CheckboxesProps) {
  return options.map(({ value, label, detail }) => {
    const isChosen = chosen.includes(value);
    return (
      <label
        key={value}
        className={
          look === 'cards'
            ? `items-center ${choiceCardClass(isChosen)}`
            : 'flex cursor-pointer items-start gap-2 text-xs'
        }
      >
        <input
          type="checkbox"
          checked={isChosen}
          onChange={() =>
            onChange(isChosen ? chosen.filter((other) => other !== value) : [...chosen, value])
          }
          className={`${look === 'rows' ? 'mt-0.5' : ''} accent-accent`}
        />
        <span className="min-w-0 wrap-anywhere text-text-primary">
          {label}
          {detail && <span className="text-text-muted"> ({detail})</span>}
        </span>
      </label>
    );
  });
}
