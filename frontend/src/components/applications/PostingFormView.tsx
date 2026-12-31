import {
  AlignLeft,
  Building2,
  CircleEllipsis,
  GraduationCap,
  ListChecks,
  type LucideIcon,
  Route,
  Sparkles,
  Wallet,
  Wrench,
} from 'lucide-react';
import type { BriefPart, SortedLine, SortedPart } from '../../api/applicationTypes';
import { BRIEF_LABELS } from './applicationMeta';

const PART_ICONS: Record<BriefPart, LucideIcon> = {
  summary: AlignLeft,
  responsibilities: ListChecks,
  requirements: GraduationCap,
  preferred: Sparkles,
  tools: Wrench,
  conditions: Wallet,
  process: Route,
  team: Building2,
  other: CircleEllipsis,
};

const LIST_CLASS = 'list-disc space-y-0.5 pl-4 marker:text-text-muted';
const LINE_CLASS = 'cursor-text select-text wrap-anywhere';

/** The lines of a part, with those below a heading of their own as one list. */
function Lines({ lines, isProse }: { lines: SortedLine[]; isProse: boolean }) {
  const groups: { heading: string; lines: string[] }[] = [];
  for (const { text, is_heading: isHeading } of lines) {
    if (isHeading || groups.length === 0) {
      groups.push({ heading: isHeading ? text : '', lines: isHeading ? [] : [text] });
    } else {
      groups[groups.length - 1].lines.push(text);
    }
  }
  return (
    <div className="mt-1 space-y-2 text-xs leading-relaxed text-text-secondary">
      {groups.map((group, index) => (
        <div key={index}>
          {group.heading && (
            <p className={`${LINE_CLASS} font-medium text-text-primary`}>{group.heading}</p>
          )}
          <ul className={isProse ? 'space-y-1' : LIST_CLASS}>
            {group.lines.map((line, at) => (
              <li key={at} className={LINE_CLASS}>
                {line}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

interface PostingFormViewProps {
  parts: SortedPart[];
  /** What the first part is: the job in short, or how the posting begins. */
  summaryLabel?: string;
  /** Follows the heading above it. */
  headingLevel?: 'h3' | 'h5';
}

/** A job posting in the parts of the standard form, in the same order for every job. */
export function PostingFormView({
  parts,
  summaryLabel = 'About this job',
  headingLevel: Heading = 'h5',
}: PostingFormViewProps) {
  return (
    <div className="grid gap-x-6 gap-y-4 @2xl:grid-cols-2">
      {parts.map(({ part, lines }) => {
        const Icon = PART_ICONS[part];
        return (
        <section key={part} className={part === 'summary' ? '@2xl:col-span-2' : 'min-w-0'}>
          <Heading className="flex cursor-text select-text items-center gap-1.5 text-xs font-semibold text-text-primary">
            <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-text-muted" />
            {part === 'summary' ? summaryLabel : BRIEF_LABELS[part]}
          </Heading>
          {part === 'tools' ? (
            <ul className="mt-1.5 flex flex-wrap gap-1">
              {lines.map(({ text }) => (
                <li
                  key={text}
                  className="cursor-text select-text rounded-md border border-border-subtle bg-surface-elevated px-1.5 py-0.5 text-[11px] font-medium wrap-anywhere text-text-secondary"
                >
                  {text}
                </li>
              ))}
            </ul>
          ) : (
            <Lines lines={lines} isProse={part === 'summary'} />
          )}
        </section>
        );
      })}
    </div>
  );
}
