import {
  ArrowLeftRight,
  Briefcase,
  Building2,
  FilePlus2,
  FileText,
  History,
  Info,
  Languages,
  Loader2,
  MessageCircleQuestion,
  Pencil,
  StickyNote,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { RefObject } from 'react';
import type { SentDocument } from '../../api/applicationTypes';
import type { EnglishRun } from '../../hooks/useEnglishTexts';
import { isOpen as isStillOpen } from '../../utils/applicationStatus';
import { localIsoDate } from '../../utils/localTime';
import { deleteHoverClass, secondaryButtonClass } from '../ui/dialogButtons';
import { TONES } from '../ui/tones';
import type { ApplicationCardProps } from './ApplicationCard';
import {
  CHANNEL_LABELS,
  DOCUMENT_NAMES,
  ORIGIN_LABELS,
  POSTING_STATUS_LABELS,
  foundThrough,
  documentsOf,
  hasBrief,
} from './applicationMeta';
import { DetailsPart } from './DetailsPart';
import { EnglishResult } from './EnglishResult';
import { HistoryTimeline } from './HistoryTimeline';
import { MatchPart } from './MatchPart';
import { OriginalText } from './OriginalText';
import { PostingPart } from './PostingPart';
import { StageTrack } from './StageTrack';

const DOCUMENTS = Object.keys(DOCUMENT_NAMES) as SentDocument[];
const TEXT_CLASS =
  'cursor-text select-text whitespace-pre-wrap text-xs leading-relaxed text-text-secondary wrap-anywhere';

/** Why something has to wait while a model writes a part of the application, or nothing. */
function waitsFor(english: EnglishRun | undefined): string | undefined {
  if (!english?.isRunning) {
    return undefined;
  }
  return english.isRenewal
    ? 'Available when the standard form is written'
    : 'Available when its texts are in English';
}

/** Offers to put the texts in English, and says how that goes. */
function EnglishNotice({
  application,
  english,
  onPutInEnglish,
}: Pick<ApplicationCardProps, 'application' | 'english' | 'onPutInEnglish'>) {
  // How it goes with the standard form alone is said with the job posting.
  const isRenewal = Boolean(english?.isRenewal);
  if (english?.isRunning && !isRenewal) {
    return (
      <p role="status" className="flex items-center gap-2 text-xs text-text-muted">
        <Loader2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 animate-spin" />
        Putting the texts in English...
      </p>
    );
  }
  return (
    <>
      {english && !isRenewal && <EnglishResult run={english} />}
      {application.needs_english && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${TONES.neutral.pill}`}
        >
          <span className="min-w-0 flex-1 basis-56 cursor-text select-text">
            {hasBrief(application.posting.brief) ||
            application.posting.status === 'none' ||
            !application.posting.description
              ? 'Some of its texts are not in English yet.'
              : application.posting.form.length > 0
                ? 'The job posting is sorted without AI. AI can also sum it up in English.'
                : 'The job posting is not in its standard English form yet.'}
          </span>
          <button
            type="button"
            disabled={english?.isRunning}
            title={waitsFor(english)}
            onClick={onPutInEnglish}
            className={secondaryButtonClass}
          >
            <Languages aria-hidden="true" className="h-3.5 w-3.5" />
            Put in English with AI
          </button>
        </div>
      )}
    </>
  );
}

/** Everything that is known about an application, and what can be done with it. */
export function ApplicationDetailsPanel({
  id,
  application,
  isStudioBusy,
  onAction,
  onWriteDocument,
  english,
  onPutInEnglish,
  onStopRenewal,
  matchRun,
  matchHeadingRef,
  onCheckMatch,
  onStopMatch,
}: ApplicationCardProps & {
  id: string;
  matchHeadingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const { posting, status, history } = application;
  const written = documentsOf(application);
  const missing = DOCUMENTS.filter((name) => !written.includes(name));
  const writing = waitsFor(english);
  // A form opened now would store the texts from before again.
  const editProps = {
    disabled: Boolean(writing),
    title: writing,
    className: secondaryButtonClass,
  };

  const facts = [
    ['Applied on', application.applied_at],
    ['How you applied', application.channel && CHANNEL_LABELS[application.channel]],
    ['Found through', foundThrough(application)],
    ['Event', application.event_name],
    ["Employer's reference", posting.external_id],
    ['Job posting', posting.status !== 'unknown' && POSTING_STATUS_LABELS[posting.status]],
    ['Added on', application.created_at && localIsoDate(application.created_at)],
  ].filter((fact): fact is [string, string] => Boolean(fact[1]));

  return (
    <div id={id} className="mt-3.5 space-y-4 border-t border-border-subtle pt-3.5">
      <div className="space-y-1">
        <StageTrack application={application} />
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => onAction('stages')}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-text-muted transition-colors hover:text-text-primary"
          >
            <ArrowLeftRight aria-hidden="true" className="h-3 w-3" />
            Change the order
          </button>
        </div>
      </div>
      <EnglishNotice
        application={application}
        english={english}
        onPutInEnglish={onPutInEnglish}
      />

      <div className="grid gap-x-6 gap-y-4 @3xl:grid-cols-[15rem_minmax(0,1fr)]">
        <div className="space-y-4 @3xl:border-r @3xl:border-border-subtle @3xl:pr-5">
          <DetailsPart title="At a glance" icon={Info}>
            <dl className="grid gap-x-4 gap-y-2 text-xs @sm:grid-cols-2 @3xl:grid-cols-1">
              {facts.map(([name, value]) => (
                <div key={name} className="min-w-0">
                  <dt className="cursor-text select-text text-[11px] text-text-muted">{name}</dt>
                  <dd className="cursor-text select-text wrap-anywhere text-text-primary">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </DetailsPart>
          <DetailsPart title="History" icon={History}>
            <HistoryTimeline history={history} />
          </DetailsPart>
        </div>

        <div className="min-w-0 space-y-4">
          {application.notes && (
            <DetailsPart title="Notes" icon={StickyNote}>
              <p className={TEXT_CLASS}>{application.notes}</p>
              <OriginalText text={application.notes_original} subject="Notes" />
            </DetailsPart>
          )}

          {application.answered_questions.length > 0 && (
            <DetailsPart title="Questions and answers" icon={MessageCircleQuestion}>
              <dl className="space-y-2">
                {application.answered_questions.map((item, index) => (
                  <div
                    key={index}
                    className="rounded-lg border border-border-subtle bg-surface-base px-3 py-2"
                  >
                    <dt className="cursor-text select-text text-xs font-medium wrap-anywhere text-text-primary">
                      {item.question}
                      <span className="block text-[11px] font-normal text-text-muted">
                        {ORIGIN_LABELS[item.origin]}
                      </span>
                    </dt>
                    <dd className="mt-1 space-y-1">
                      <p className={TEXT_CLASS}>{item.answer}</p>
                      <OriginalText
                        text={[item.original_question, item.original_answer]
                          .filter(Boolean)
                          .join('\n')}
                        subject={item.question}
                      />
                    </dd>
                  </div>
                ))}
              </dl>
            </DetailsPart>
          )}

          {application.company_research && (
            <DetailsPart title="About the company" icon={Building2}>
              <p className={TEXT_CLASS}>{application.company_research}</p>
              <OriginalText
                text={application.company_research_original}
                subject="About the company"
              />
            </DetailsPart>
          )}

          <MatchPart
            application={application}
            run={matchRun}
            // A check that puts the texts in English first does not wait for itself.
            blocked={matchRun?.isRunning ? undefined : writing}
            headingRef={matchHeadingRef}
            onCheck={onCheckMatch}
            onStop={onStopMatch}
            onEditPosting={() => onAction('posting')}
          />

          {posting.status === 'none' ? (
            posting.description && (
              <DetailsPart title="Context" icon={Briefcase}>
                <p className={TEXT_CLASS}>{posting.description}</p>
              </DetailsPart>
            )
          ) : (
            <PostingPart
              posting={posting}
              run={english?.isRenewal ? english : undefined}
              blocked={
                (matchRun?.isRunning && 'Available when the match is checked') ||
                (english?.isRenewal ? undefined : writing)
              }
              onRenew={() => onAction('renewal')}
              onKeep={() => onAction('fits')}
              onStop={onStopRenewal}
            />
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-t border-border-subtle pt-3.5">
        <button type="button" onClick={() => onAction('details')} {...editProps}>
          <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
          Edit Application
        </button>
        <button type="button" onClick={() => onAction('posting')} {...editProps}>
          <FileText aria-hidden="true" className="h-3.5 w-3.5" />
          Edit Job Posting
        </button>
        {isStillOpen(status) &&
          missing.map((name) => (
            <button
              key={name}
              type="button"
              disabled={isStudioBusy}
              title={isStudioBusy ? 'Available when the current documents are done' : undefined}
              onClick={() => onWriteDocument(name)}
              className={secondaryButtonClass}
            >
              <FilePlus2 aria-hidden="true" className="h-3.5 w-3.5" />
              Write a {DOCUMENT_NAMES[name]}
            </button>
          ))}
        {history.length > 1 && (
          <button type="button" onClick={() => onAction('undo')} className={secondaryButtonClass}>
            <Undo2 aria-hidden="true" className="h-3.5 w-3.5" />
            Undo Last Step
          </button>
        )}
        <button
          type="button"
          onClick={() => onAction('delete')}
          className={`${secondaryButtonClass} ${deleteHoverClass}`}
        >
          <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
          Delete
        </button>
      </div>
    </div>
  );
}
