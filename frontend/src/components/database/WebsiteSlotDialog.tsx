import { Globe2 } from 'lucide-react';
import { useState } from 'react';
import { countOf } from '../../utils/countOf';
import type { WebsiteSlotConflict } from '../../utils/websiteSlots';
import { pickLocalized } from './sectionMeta';
import { primaryButtonClass, quietButtonClass, secondaryButtonClass } from '../ui/dialogButtons';
import { DialogFrame } from '../ui/DialogFrame';

interface WebsiteSlotDialogProps {
  conflict: WebsiteSlotConflict;
  /** Name of the project being saved. */
  projectName: string;
  locale?: string;
  /** Hide the chosen projects, then save. */
  onConfirm: (hideIds: string[]) => void;
  /** Save the project without showing it on the website. */
  onKeepOffWebsite: () => void;
  onCancel: () => void;
}

function yearsOf(timeline: { startDate: string; endDate: string | null } | undefined): string {
  const start = timeline?.startDate?.slice(0, 4) ?? '';
  const end = timeline?.endDate ? timeline.endDate.slice(0, 4) : 'Present';
  return start ? (start === end ? start : `${start}–${end}`) : '';
}

/**
 * Asked when a project would exceed the website's project cap: pick the shown
 * project(s) to hide ("Show on website" turned off), or keep the new one off
 * the website.
 */
export function WebsiteSlotDialog({
  conflict,
  projectName,
  locale = 'en',
  onConfirm,
  onKeepOffWebsite,
  onCancel,
}: WebsiteSlotDialogProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const { limit, shown, required } = conflict;
  const name = projectName.trim() || 'This project';

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));

  return (
    <DialogFrame
      testId="website-slot-dialog"
      icon={Globe2}
      title={`The website shows up to ${countOf(limit, 'project')}`}
      description={
        <>
          To show “{name}” on the website, choose{' '}
          {required === 1 ? 'a project' : `${required} projects`} to hide. Hidden projects stay in
          your database with “Show on website” turned off.
        </>
      }
      onClose={onCancel}
      footer={
        <>
          <button type="button" onClick={onCancel} className={quietButtonClass}>
            Cancel
          </button>
          <button type="button" onClick={onKeepOffWebsite} className={secondaryButtonClass}>
            Save without showing it
          </button>
          <button
            type="button"
            disabled={selected.length < required}
            onClick={() => onConfirm(selected)}
            className={primaryButtonClass}
          >
            {selected.length > 1 ? `Hide ${selected.length} & save` : 'Hide & save'}
          </button>
        </>
      }
    >
      <fieldset className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-5 py-3">
        <legend className="sr-only">Projects shown on the website</legend>
        {shown.map((project) => {
          const checked = selected.includes(project._id);
          const years = yearsOf(project.timeline);
          return (
            <label
              key={project._id}
              className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors ${
                checked
                  ? 'border-accent bg-accent/10 text-text-primary'
                  : 'border-border-subtle text-text-secondary hover:border-accent/50'
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggle(project._id)}
                className="h-3.5 w-3.5 accent-accent"
              />
              <span className="min-w-0 flex-1 truncate font-medium">
                {pickLocalized(project.name, locale) || project._id}
              </span>
              {years && <span className="shrink-0 text-[11px] text-text-muted">{years}</span>}
            </label>
          );
        })}
      </fieldset>
    </DialogFrame>
  );
}
