import { Globe2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { WebsiteSlotConflict } from '../../utils/websiteSlots';
import { pickLocalized } from './sectionMeta';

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

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onCancel]);

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="website-slot-title"
        aria-describedby="website-slot-description"
        data-testid="website-slot-dialog"
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface-panel shadow-2xl"
      >
        <div className="flex items-start gap-2.5 border-b border-border-subtle px-5 py-4">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
            <Globe2 className="h-4 w-4" />
          </div>
          <div>
            <h2
              id="website-slot-title"
              className="cursor-text select-text text-sm font-semibold text-text-primary"
            >
              The website shows up to {limit} {limit === 1 ? 'project' : 'projects'}
            </h2>
            <p
              id="website-slot-description"
              className="mt-0.5 cursor-text select-text text-xs leading-relaxed text-text-muted"
            >
              To show “{name}” on the website, choose{' '}
              {required === 1 ? 'a project' : `${required} projects`} to hide. Hidden projects
              stay in your database with “Show on website” turned off.
            </p>
          </div>
        </div>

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

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle bg-surface-elevated/40 px-5 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex cursor-pointer select-none items-center rounded-lg px-3 py-2 text-xs font-medium text-text-muted transition-colors hover:text-text-primary"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onKeepOffWebsite}
            className="inline-flex cursor-pointer select-none items-center rounded-lg border border-border-subtle bg-surface-panel px-3.5 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-accent/50 hover:text-text-primary"
          >
            Save without showing it
          </button>
          <button
            type="button"
            disabled={selected.length < required}
            onClick={() => onConfirm(selected)}
            className="inline-flex cursor-pointer select-none items-center rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors enabled:hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
          >
            {selected.length > 1 ? `Hide ${selected.length} & save` : 'Hide & save'}
          </button>
        </div>
      </div>
    </div>
  );
}
