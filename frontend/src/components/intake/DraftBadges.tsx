import { ClipboardCheck, PencilLine, Sparkles, Trash2 } from 'lucide-react';
import { formatProviderLabel } from '../../utils/providerLabel';
import { DATABASE_NAV_ICONS } from '../database/databaseNavIcons';
import { type DatabaseNavKey, databaseNavLabel } from '../database/sectionMeta';
import { Pill } from '../ui/Pill';

interface DraftBadgesProps {
  section: DatabaseNavKey;
  /** What saving it does, when it does not add an entry. */
  action?: 'update' | 'delete';
  /** The notes did not ask for it, such as an implied award or a stronger tagline. */
  isSuggested?: boolean;
  /** Which of several drafts it is. */
  positionLabel?: string;
  /** The provider and the model that wrote it. */
  writtenBy?: { provider: string; model: string };
}

/** What a draft is about, in the pills of the entries it becomes one of. */
export function DraftBadges({
  section,
  action,
  isSuggested = false,
  positionLabel,
  writtenBy,
}: DraftBadgesProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <span data-testid="intake-draft-section-badge">
        <Pill icon={DATABASE_NAV_ICONS[section]}>
          {section === 'core' ? 'Tagline & About' : databaseNavLabel(section)}
        </Pill>
      </span>
      {action === 'update' && <Pill icon={PencilLine}>Update</Pill>}
      {/* The edge of its card has the same color. */}
      {action === 'delete' ? (
        <Pill icon={Trash2} tone="bad">
          Delete
        </Pill>
      ) : (
        <Pill icon={ClipboardCheck} tone="yours">
          To review
        </Pill>
      )}
      {isSuggested && (
        <span title="Your notes did not ask for this: the assistant suggests it">
          <Pill icon={Sparkles}>Suggested</Pill>
        </span>
      )}
      <span className="flex cursor-text select-text flex-wrap gap-x-3 text-[11px] text-text-muted">
        {positionLabel && <span>{positionLabel}</span>}
        {writtenBy && (
          <span
            data-testid="intake-draft-provider-badge"
            title="AI provider and model that drafted this entry"
          >
            {formatProviderLabel(writtenBy.provider)} •{' '}
            <span className="font-mono">{writtenBy.model}</span>
          </span>
        )}
      </span>
    </div>
  );
}
