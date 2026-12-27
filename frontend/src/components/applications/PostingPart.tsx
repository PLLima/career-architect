import { Briefcase } from 'lucide-react';
import type { Posting } from '../../api/applicationTypes';
import { hasBrief } from './applicationMeta';
import { DetailsPart } from './DetailsPart';
import { OriginalText } from './OriginalText';
import { OutdatedNote } from './OutdatedNote';
import { PostingBriefView } from './PostingBriefView';

/** What the job posting says, in its standard form, and its own text on request. */
export function PostingPart({ posting }: { posting: Posting }) {
  const hasForm = hasBrief(posting.brief);
  return (
    <DetailsPart title="Job posting" icon={Briefcase}>
      {posting.is_brief_outdated && (
        <OutdatedNote>
          This standard form is out of date, because the text of the job posting was changed after
          it was written. You can correct it with Edit Job Posting.
        </OutdatedNote>
      )}
      {hasForm && <PostingBriefView brief={posting.brief} />}
      <OriginalText text={posting.description} subject="Job posting" />
      {!hasForm && !posting.description && (
        <p className="cursor-text select-text text-xs text-text-muted">
          Its text was not kept. You can add it by editing the job posting.
        </p>
      )}
    </DetailsPart>
  );
}
