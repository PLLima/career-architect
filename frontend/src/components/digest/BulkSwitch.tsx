import { CircleCheckBig, CircleOff, Undo2 } from 'lucide-react';
import { countOf } from '../../utils/countOf';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { ActionButton } from './ActionButton';

/** Many lists that were switched together, for as long as that can be undone in one step. */
export interface BulkChange {
  at: string;
  keys: string[];
  isOn: boolean;
}

interface BulkSwitchProps {
  /** How many lists are shown, and how many of them are in use. */
  total: number;
  used: number;
  last: BulkChange | null;
  problem: string | undefined;
  onSwitch: (isOn: boolean) => void;
  onUndo: () => void;
}

/** Uses every list that is shown, or none of them. */
export function BulkSwitch({ total, used, last, problem, onSwitch, onUndo }: BulkSwitchProps) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="min-w-0 cursor-text select-text text-xs text-text-secondary">
          <span className="font-semibold text-text-primary">
            {used.toLocaleString('en-US')} of {countOf(total, 'list')}
          </span>{' '}
          shown here {used === 1 ? 'is' : 'are'} in use
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <ActionButton
            icon={CircleCheckBig}
            isOff={used === total}
            className={`${secondaryButtonClass} [&>svg]:text-success`}
            onClick={() => onSwitch(true)}
          >
            Use All
          </ActionButton>
          <ActionButton
            icon={CircleOff}
            isOff={used === 0}
            className={`${secondaryButtonClass} [&>svg]:text-danger`}
            onClick={() => onSwitch(false)}
          >
            Use None
          </ActionButton>
        </div>
      </div>
      <div role="status" className="empty:hidden">
        {last && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border-subtle px-3.5 py-2 text-xs text-text-secondary">
            <p className="min-w-0 cursor-text select-text">
              {countOf(last.keys.length, 'list')} {last.keys.length === 1 ? 'is' : 'are'}{' '}
              {last.isOn ? 'in use now.' : 'no longer in use.'}
            </p>
            <ActionButton icon={Undo2} onClick={onUndo}>
              Undo
            </ActionButton>
          </div>
        )}
      </div>
      {problem && (
        <p role="alert" className="cursor-text select-text text-xs wrap-anywhere text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}
