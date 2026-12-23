import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { overLimit } from '../../utils/linkedinBrowse';
import type { LinkedInField } from '../../utils/linkedinExport';
import type { CopyStatus } from '../../utils/linkedinSnapshot';
import { diffWords } from '../../utils/wordDiff';
import { DraftWarnings } from './WriteWithAiButton';
import { copyButtonClass } from './syncStyles';

const STATUS_BADGE: Record<Exclude<CopyStatus, 'copied'>, { label: string; className: string }> = {
  new: { label: 'Not copied yet', className: 'bg-surface-elevated text-text-muted' },
  changed: {
    label: 'Changed since last copy',
    className: 'bg-amber-500/15 text-warning',
  },
};

const formatCount = (value: number) => value.toLocaleString('en-US');

export function CharacterCount({ length, limit }: { length: number; limit?: number }) {
  if (!limit) {
    return <span className="text-[11px] text-text-muted">{formatCount(length)} characters</span>;
  }
  const over = length > limit;
  return (
    <span
      className={`text-[11px] ${over ? 'font-semibold text-danger' : 'text-text-muted'}`}
    >
      {formatCount(length)} / {formatCount(limit)}
      {over && ` — ${formatCount(length - limit)} over LinkedIn’s limit`}
    </span>
  );
}

interface LinkedInFieldRowProps {
  field: LinkedInField;
  /** Language of the text. */
  locale: string;
  status: CopyStatus;
  previous: string | undefined;
  copied: boolean;
  failed: boolean;
  onCopy: () => void;
  /** The pill whose copy just worked, if any. */
  copiedPill: string | null;
  onCopyPill: (pill: string) => void;
  onDiscardDraft: () => void;
}

/** Skills as pills: LinkedIn takes them one by one, so each copies itself. */
function PillList({
  field,
  copiedPill,
  onCopyPill,
}: Pick<LinkedInFieldRowProps, 'field' | 'copiedPill' | 'onCopyPill'>) {
  const limit = field.limit ?? Infinity;
  return (
    <>
      <ul aria-label={field.label} className="flex flex-wrap gap-1.5">
        {(field.pills ?? []).map((pill) => (
          <li key={pill}>
            <button
              type="button"
              aria-label={`Copy skill ${pill}`}
              onClick={() => onCopyPill(pill)}
              className={`inline-flex cursor-pointer select-none items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors hover:border-accent hover:text-accent ${
                pill.length > limit
                  ? 'border-red-500/50 text-danger'
                  : 'border-border-subtle bg-surface-elevated text-text-primary'
              }`}
            >
              {copiedPill === pill && <Check className="h-3 w-3 text-success" />}
              {pill}
            </button>
          </li>
        ))}
      </ul>
      {field.hint && <p className="text-[11px] text-text-muted">{field.hint}</p>}
    </>
  );
}

/** One value to paste into LinkedIn, with its length, copy state and changes. */
export function LinkedInFieldRow({
  field,
  locale,
  status,
  previous,
  copied,
  failed,
  onCopy,
  copiedPill,
  onCopyPill,
  onDiscardDraft,
}: LinkedInFieldRowProps) {
  const textLanguage = field.info ? undefined : locale;
  const [showChanges, setShowChanges] = useState(false);
  const badge = field.info || status === 'copied' ? null : STATUS_BADGE[status];
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-text-secondary">{field.label}</span>
          {badge && (
            <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-medium ${badge.className}`}>
              {badge.label}
            </span>
          )}
          {field.draft && (
            <>
              <span className="rounded-full bg-accent/15 px-1.5 py-0.5 text-[11px] font-medium text-accent">
                Written by AI
              </span>
              <button
                type="button"
                aria-label={`Use my Career Database text in all languages for ${field.label}`}
                onClick={onDiscardDraft}
                className="cursor-pointer text-[11px] font-medium text-accent underline-offset-2 hover:underline"
              >
                Use my Career Database text in all languages
              </button>
            </>
          )}
          {status === 'changed' && previous !== undefined && !field.info && (
            <button
              type="button"
              aria-pressed={showChanges}
              onClick={() => setShowChanges((prev) => !prev)}
              className="cursor-pointer text-[11px] font-medium text-accent underline-offset-2 hover:underline"
            >
              {showChanges ? 'Hide changes' : 'Show changes'}
            </button>
          )}
        </span>
        {!field.info && (
          <span className="flex items-center gap-2">
            {field.pills ? (
              <span className="text-[11px] text-text-muted">
                {field.pills.length} {field.pills.length === 1 ? 'skill' : 'skills'}
                {overLimit(field) > 0 && ', some over LinkedIn’s limit'}
              </span>
            ) : (
              <CharacterCount length={field.text.length} limit={field.limit} />
            )}
            <button
              type="button"
              onClick={onCopy}
              className={copyButtonClass}
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copied ? 'Copied' : failed ? 'Copy failed' : field.pills ? 'Copy all' : 'Copy'}
              <span className="sr-only"> {field.label}</span>
            </button>
          </span>
        )}
      </div>
      {showChanges && previous !== undefined ? (
        <p
          data-testid="linkedin-diff"
          lang={textLanguage}
          className="cursor-text select-text whitespace-pre-wrap rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-xs leading-relaxed text-text-primary"
        >
          {diffWords(previous, field.text).map((segment, index) =>
            segment.type === 'same' ? (
              <span key={index}>{segment.text}</span>
            ) : segment.type === 'added' ? (
              <ins
                key={index}
                className="bg-emerald-500/15 text-success no-underline"
              >
                {segment.text}
              </ins>
            ) : (
              <del key={index} className="bg-red-500/10 text-danger">
                {segment.text}
              </del>
            ),
          )}
        </p>
      ) : field.pills ? (
        <PillList field={field} copiedPill={copiedPill} onCopyPill={onCopyPill} />
      ) : (
        <p
          lang={textLanguage}
          className={`cursor-text select-text whitespace-pre-wrap text-xs leading-relaxed ${
            field.info
              ? 'text-text-muted'
              : 'rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-text-primary'
          }`}
        >
          {field.text}
        </p>
      )}
      {field.draft?.outdated && (
        <p className="text-[11px] text-warning">
          This entry changed in your Career Database since the text was written.
        </p>
      )}
      <DraftWarnings warnings={field.draft?.warnings ?? []} />
    </div>
  );
}
