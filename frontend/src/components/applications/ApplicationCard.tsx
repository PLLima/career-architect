import {
  ChevronDown,
  FilePlus2,
  FileText,
  Pencil,
  RefreshCcw,
  Trash2,
  Undo2,
} from 'lucide-react';
import { type ReactNode, useId } from 'react';
import type { Application, SentDocument } from '../../api/applicationTypes';
import type { DocumentArchiveCollection } from '../../api/profileTypes';
import {
  isOpen as isStillOpen,
  type Situation,
  situationOf,
  statusLabel,
} from '../../utils/applicationStatus';
import { localIsoDate } from '../../utils/localTime';
import { primaryButtonClass, secondaryButtonClass } from '../ui/dialogButtons';
import { OpenLinkButton } from '../ui/OpenLinkButton';
import {
  CHANNEL_LABELS,
  DOCUMENT_NAMES,
  ORIGIN_LABELS,
  POSTING_STATUS_LABELS,
  SOURCE_LABELS,
} from './applicationMeta';

/** What a dialog of an application is for. */
export type ApplicationAction = 'status' | 'posting' | 'details' | 'undo' | 'delete';

const SITUATION_CLASS: Record<Situation, string> = {
  mine: 'border-amber-500/40 bg-amber-500/10 text-warning',
  theirs: 'border-sky-500/40 bg-sky-500/10 text-info',
  closed: 'border-border-subtle bg-surface-elevated text-text-secondary',
};

const COLLECTIONS: Record<SentDocument, DocumentArchiveCollection> = {
  resume: 'resumes',
  cover_letter: 'coverLetters',
};
const DOCUMENTS = Object.keys(DOCUMENT_NAMES) as SentDocument[];

function StatusPill({ status }: Pick<Application, 'status'>) {
  const isAccepted = status.state === 'accepted';
  return (
    <span
      className={`cursor-text select-text rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
        isAccepted
          ? 'border-emerald-500/40 bg-emerald-500/10 text-success'
          : SITUATION_CLASS[situationOf(status)]
      }`}
    >
      {statusLabel(status)}
    </span>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h4 className="cursor-text select-text text-xs font-semibold text-text-primary">{title}</h4>
      {children}
    </section>
  );
}

const TEXT_CLASS =
  'cursor-text select-text whitespace-pre-wrap text-xs leading-relaxed text-text-secondary wrap-anywhere';

interface ApplicationCardProps {
  application: Application;
  isExpanded: boolean;
  onToggle: () => void;
  documentUrl: (collection: DocumentArchiveCollection, id: string) => string;
  /** While documents are being written, the Studio cannot take another position. */
  isStudioBusy: boolean;
  onAction: (action: ApplicationAction) => void;
  onWriteDocument: (document: SentDocument) => void;
}

/** One application: where it stands, what was sent, and on request everything else. */
export function ApplicationCard({
  application,
  isExpanded,
  onToggle,
  documentUrl,
  isStudioBusy,
  onAction,
  onWriteDocument,
}: ApplicationCardProps) {
  const { posting, status, history } = application;
  const titleId = useId();
  const detailsId = useId();
  const hasApplied = status.stage !== 'preparation';
  const written = { resume: application.resume_id, cover_letter: application.cover_letter_id };
  const missing = DOCUMENTS.filter((name) => !written[name]);

  const facts = [
    ['Applied on', application.applied_at],
    ['How you applied', application.channel && CHANNEL_LABELS[application.channel]],
    ['Found through', posting.source && SOURCE_LABELS[posting.source]],
    ['Event', posting.event_name],
    ["Employer's reference", posting.external_id],
    ['Posting', posting.status !== 'unknown' && POSTING_STATUS_LABELS[posting.status]],
    ['Kept since', posting.fetched_at && localIsoDate(posting.fetched_at)],
  ].filter((fact): fact is [string, string] => Boolean(fact[1]));

  return (
    <article
      aria-labelledby={titleId}
      className="@container rounded-xl border border-border-subtle bg-surface-panel p-3.5 transition hover:border-accent/40"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-60 space-y-1">
          <h3
            id={titleId}
            className="cursor-text select-text text-sm font-semibold wrap-anywhere text-text-primary"
          >
            {posting.title || 'Untitled position'}
          </h3>
          <p className="cursor-text select-text text-xs wrap-anywhere text-text-muted">
            {[
              posting.company,
              posting.country,
              application.applied_at && `Applied ${application.applied_at}`,
            ]
              .filter(Boolean)
              .join(' • ')}
          </p>
          <StatusPill status={status} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-describedby={titleId}
            onClick={() => onAction('status')}
            className={primaryButtonClass}
          >
            <RefreshCcw aria-hidden="true" className="h-3.5 w-3.5" />
            Update Status
          </button>
          <button
            type="button"
            aria-expanded={isExpanded}
            aria-controls={isExpanded ? detailsId : undefined}
            aria-describedby={titleId}
            onClick={onToggle}
            className={secondaryButtonClass}
          >
            Details
            <ChevronDown
              aria-hidden="true"
              className={`h-3.5 w-3.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
            />
          </button>
        </div>
      </div>

      <ul className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-text-muted">
        {DOCUMENTS.filter((name) => written[name]).map((name) => (
          <li key={name} className="flex flex-wrap items-center gap-2">
            {application[name] ? (
              <OpenLinkButton
                href={documentUrl(COLLECTIONS[name], application[name].id)}
                label={`Open ${DOCUMENT_NAMES[name]}`}
                subject={posting.title}
              />
            ) : (
              <span className="cursor-text select-text">{DOCUMENT_NAMES[name]} deleted</span>
            )}
            {hasApplied && (
              <span className="cursor-text select-text">
                {application.sent_documents.includes(name) ? 'Sent' : 'Not sent'}
              </span>
            )}
          </li>
        ))}
      </ul>

      {isExpanded && (
        <div id={detailsId} className="mt-3.5 space-y-4 border-t border-border-subtle pt-3.5">
          {facts.length > 0 && (
            <dl className="grid gap-x-4 gap-y-2 text-xs @md:grid-cols-2 @3xl:grid-cols-3">
              {facts.map(([name, value]) => (
                <div key={name} className="min-w-0">
                  <dt className="cursor-text select-text text-[11px] text-text-muted">{name}</dt>
                  <dd className="cursor-text select-text wrap-anywhere text-text-primary">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          )}

          <Part title="History">
            <ol className="space-y-1.5">
              {history.map((step, index) => (
                <li
                  // Steps are only added and taken back at the end.
                  key={index}
                  className="cursor-text select-text text-xs text-text-secondary"
                >
                  <span className="font-medium text-text-primary">{statusLabel(step)}</span>
                  {step.date && <span className="tabular-nums"> • {step.date}</span>}
                  {step.note && <span className={`${TEXT_CLASS} block`}>{step.note}</span>}
                </li>
              ))}
            </ol>
          </Part>

          {application.notes && (
            <Part title="Notes">
              <p className={TEXT_CLASS}>{application.notes}</p>
            </Part>
          )}

          {application.answered_questions.length > 0 && (
            <Part title="Questions and answers">
              <dl className="space-y-2">
                {application.answered_questions.map(({ question, answer, origin }, index) => (
                  <div key={index}>
                    <dt className="cursor-text select-text text-xs font-medium wrap-anywhere text-text-primary">
                      {question}{' '}
                      <span className="font-normal text-text-muted">({ORIGIN_LABELS[origin]})</span>
                    </dt>
                    <dd className={TEXT_CLASS}>{answer}</dd>
                  </div>
                ))}
              </dl>
            </Part>
          )}

          {application.company_research && (
            <Part title="About the company">
              <p className={TEXT_CLASS}>{application.company_research}</p>
            </Part>
          )}

          <Part title="Job posting">
            {posting.description ? (
              <div
                role="region"
                aria-label={`Job posting: ${posting.title}`}
                // It scrolls, so the keyboard has to reach it.
                tabIndex={0}
                className="max-h-80 overflow-y-auto rounded-lg border border-border-subtle bg-surface-base p-3"
              >
                <p className={TEXT_CLASS}>{posting.description}</p>
              </div>
            ) : (
              <p className="cursor-text select-text text-xs text-text-muted">
                Its text was not kept. You can add it by editing the job posting.
              </p>
            )}
          </Part>

          <div className="flex flex-wrap gap-2 border-t border-border-subtle pt-3.5">
            <button
              type="button"
              onClick={() => onAction('details')}
              className={secondaryButtonClass}
            >
              <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
              Edit Application
            </button>
            <button
              type="button"
              onClick={() => onAction('posting')}
              className={secondaryButtonClass}
            >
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
              <button
                type="button"
                onClick={() => onAction('undo')}
                className={secondaryButtonClass}
              >
                <Undo2 aria-hidden="true" className="h-3.5 w-3.5" />
                Undo Last Step
              </button>
            )}
            <button
              type="button"
              onClick={() => onAction('delete')}
              className={`${secondaryButtonClass} enabled:hover:border-red-500/40! enabled:hover:text-danger!`}
            >
              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
              Delete
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
