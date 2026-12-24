import type { PostingBrief } from '../../api/applicationTypes';
import { BRIEF_LABELS, BRIEF_PARTS } from './applicationMeta';

/** A job posting in its standard form: the same parts in the same order for every job. */
export function PostingBriefView({ brief }: { brief: PostingBrief }) {
  return (
    <div className="grid gap-x-5 gap-y-3 @2xl:grid-cols-2">
      {BRIEF_PARTS.filter((part) => brief[part].length > 0).map((part) => (
        <section key={part} className={part === 'summary' ? '@2xl:col-span-2' : ''}>
          <h5 className="cursor-text select-text text-[11px] font-semibold text-text-muted">
            {BRIEF_LABELS[part]}
          </h5>
          {part === 'tools' ? (
            <ul className="mt-1 flex flex-wrap gap-1">
              {brief.tools.map((tool) => (
                <li
                  key={tool}
                  className="cursor-text select-text rounded-md border border-border-subtle bg-surface-elevated px-1.5 py-0.5 text-[11px] font-medium wrap-anywhere text-text-secondary"
                >
                  {tool}
                </li>
              ))}
            </ul>
          ) : (
            <ul
              className={`mt-0.5 space-y-0.5 text-xs leading-relaxed text-text-secondary ${
                part === 'summary' ? '' : 'list-disc pl-4 marker:text-text-muted'
              }`}
            >
              {brief[part].map((line, index) => (
                <li key={index} className="cursor-text select-text wrap-anywhere">
                  {line}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
