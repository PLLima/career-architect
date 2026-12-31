import type { PostingBrief } from '../../api/applicationTypes';
import { BRIEF_LABELS, BRIEF_PARTS } from './applicationMeta';
import { PostingFormView } from './PostingFormView';

/** The standard form of a job posting that a model wrote or somebody edited. */
export function PostingBriefView({ brief }: { brief: PostingBrief }) {
  return (
    <PostingFormView
      summaryLabel={BRIEF_LABELS.summary}
      parts={BRIEF_PARTS.filter((part) => brief[part].length > 0).map((part) => ({
        part,
        lines: brief[part].map((text) => ({ text, is_heading: false })),
      }))}
    />
  );
}
