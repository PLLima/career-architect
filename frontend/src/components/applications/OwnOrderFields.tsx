import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { Stage } from '../../api/applicationTypes';
import { announce } from '../../utils/announce';
import { STAGES, STAGE_LABELS } from '../../utils/applicationStatus';
import { isPossibleOrder, isSameOrder } from '../../utils/stageTrack';
import { smallButtonClass, secondaryButtonClass } from '../ui/dialogButtons';
import { STAGE_ICONS } from './stageLook';

type Change = 'up' | 'down' | 'remove' | 'add';

/** The order after a change of one stage. A new one comes right before the offer. */
function changed(stages: readonly Stage[], stage: Stage, change: Change): Stage[] {
  const others: Stage[] = stages.filter((other) => other !== stage);
  if (change === 'remove') {
    return others;
  }
  const index = stages.indexOf(stage);
  const place = { up: Math.max(index - 1, 0), down: index + 1, add: others.length - 1 }[change];
  return [...others.slice(0, place), stage, ...others.slice(place)];
}

function canChange(stages: readonly Stage[], stage: Stage, change: Change): boolean {
  const next = changed(stages, stage, change);
  return !isSameOrder(next, stages) && isPossibleOrder(next);
}

interface OwnOrderFieldsProps {
  stages: readonly Stage[];
  onChange: (stages: Stage[]) => void;
}

/** Arranges the stages by hand. What would break the order cannot be pressed. */
export function OwnOrderFields({ stages, onChange }: OwnOrderFieldsProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  /** The buttons to go on with after a change, the best one first. */
  const nextButtons = useRef<string[]>([]);
  useEffect(() => {
    // The one that was pressed can be gone, or lead nowhere any more.
    for (const name of nextButtons.current) {
      const button = boxRef.current?.querySelector<HTMLElement>(
        `[data-change="${name}"]:not(:disabled)`,
      );
      if (button) {
        button.focus();
        break;
      }
    }
    nextButtons.current = [];
  }, [stages]);

  const make = (stage: Stage, change: Change) => {
    const next = changed(stages, stage, change);
    const other = { up: 'down', down: 'up', add: 'up', remove: 'add' }[change];
    nextButtons.current = [change, other, 'down', 'remove'].map((name) => `${name}:${stage}`);
    onChange(next);
    announce(
      change === 'remove'
        ? `${STAGE_LABELS[stage]} removed.`
        : `${STAGE_LABELS[stage]} is now stage ${next.indexOf(stage) + 1} of ${next.length}.`,
    );
  };
  const buttonProps = (stage: Stage, change: Change) => ({
    type: 'button' as const,
    'data-change': `${change}:${stage}`,
    disabled: !canChange(stages, stage, change),
    onClick: () => make(stage, change),
  });

  return (
    <div
      ref={boxRef}
      role="group"
      aria-label="Your own order"
      className="space-y-2.5 rounded-xl border border-border-subtle p-3"
    >
      <p className="cursor-text select-text text-[11px] leading-relaxed text-text-muted">
        Preparation, Documents and Offer are always there. The preparation comes before the
        documents, and the offer comes last.
      </p>
      <ol className="space-y-1.5">
        {stages.map((stage) => {
          const Icon = STAGE_ICONS[stage];
          const name = STAGE_LABELS[stage];
          return (
            <li
              key={stage}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-panel px-3 py-1.5"
            >
              <span className="flex cursor-text select-text items-center gap-2 text-xs font-medium text-text-primary">
                <Icon aria-hidden="true" className="h-3.5 w-3.5 text-text-muted" />
                {name}
              </span>
              <span className="flex gap-1.5">
                <button
                  {...buttonProps(stage, 'up')}
                  aria-label={`Move ${name} up`}
                  className={smallButtonClass}
                >
                  <ArrowUp aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
                <button
                  {...buttonProps(stage, 'down')}
                  aria-label={`Move ${name} down`}
                  className={smallButtonClass}
                >
                  <ArrowDown aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
                <button
                  {...buttonProps(stage, 'remove')}
                  aria-label={`Remove ${name}`}
                  className={smallButtonClass}
                >
                  <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap gap-1.5">
        {STAGES.filter((stage) => !stages.includes(stage)).map((stage) => (
          <button key={stage} {...buttonProps(stage, 'add')} className={secondaryButtonClass}>
            <Plus aria-hidden="true" className="h-3.5 w-3.5" />
            Add {STAGE_LABELS[stage]}
          </button>
        ))}
      </div>
    </div>
  );
}
