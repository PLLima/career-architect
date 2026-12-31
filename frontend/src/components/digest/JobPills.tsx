import { BriefcaseBusiness, Scale } from 'lucide-react';
import type { FoundJob } from '../../api/digestTypes';
import { fitLabel } from '../../utils/fitLabels';
import { Pill } from '../ui/Pill';
import { LEVEL_LABELS, PART_TONES, WORKPLACE_LABELS } from './digestMeta';
import { FIT_TONES, WORKPLACE_ICONS, statesOf } from './jobLooks';

/** What a job is in a few words, each of them with an icon. */
export function JobPills({ job }: { job: FoundJob }) {
  const { fit, level, works } = job;
  return (
    <>
      {statesOf(job).map(({ part, label, icon }) => (
        <Pill key={part} icon={icon} tone={PART_TONES[part]}>
          {label}
        </Pill>
      ))}
      <Pill icon={Scale} tone={FIT_TONES[fit.level]}>
        {fitLabel(fit)}
      </Pill>
      <Pill icon={BriefcaseBusiness}>{LEVEL_LABELS[level]}</Pill>
      {works && <Pill icon={WORKPLACE_ICONS[works]}>{WORKPLACE_LABELS[works]}</Pill>}
    </>
  );
}
