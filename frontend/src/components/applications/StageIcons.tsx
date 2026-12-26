import { Fragment } from 'react';
import type { Stage } from '../../api/applicationTypes';
import { STAGE_LABELS } from '../../utils/applicationStatus';
import { STAGE_ICONS } from './stageLook';

/** An order of stages as a small row of icons, which screen readers read as a list of names. */
export function StageIcons({ stages, id }: { stages: readonly Stage[]; id?: string }) {
  return (
    <span className="flex items-center">
      <span id={id} className="sr-only">
        {stages.map((stage) => STAGE_LABELS[stage]).join(', ')}
      </span>
      {stages.map((stage, index) => {
        const Icon = STAGE_ICONS[stage];
        return (
          <Fragment key={stage}>
            {index > 0 && <span aria-hidden="true" className="h-px w-2.5 bg-text-muted @2xs:w-4" />}
            <span
              aria-hidden="true"
              title={STAGE_LABELS[stage]}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-text-muted text-text-secondary"
            >
              <Icon className="h-3 w-3" />
            </span>
          </Fragment>
        );
      })}
    </span>
  );
}
