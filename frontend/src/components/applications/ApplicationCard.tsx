import {
  CalendarDays,
  ChevronDown,
  type LucideIcon,
  MapPin,
  RefreshCcw,
  Scale,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { Application, SentDocument } from '../../api/applicationTypes';
import type { DocumentArchiveCollection } from '../../api/profileTypes';
import type { EnglishRun } from '../../hooks/useEnglishTexts';
import type { MatchRun } from '../../hooks/useMatchChecks';
import { type Situation, canHaveSent, situationOf } from '../../utils/applicationStatus';
import { primaryButtonClass, secondaryButtonClass } from '../ui/dialogButtons';
import { OpenLinkButton } from '../ui/OpenLinkButton';
import { ApplicationDetailsPanel } from './ApplicationDetailsPanel';
import { DOCUMENT_NAMES, documentsOf } from './applicationMeta';
import { matchLabel } from './matchMeta';
import { StatusPill } from './StatusPill';

/** What a dialog of an application is for. */
export type ApplicationAction =
  | 'status'
  | 'stages'
  | 'posting'
  | 'renewal'
  | 'fits'
  | 'details'
  | 'undo'
  | 'delete';

const EDGE_CLASS: Record<Situation, string> = {
  mine: 'border-l-amber-500',
  theirs: 'border-l-sky-500',
  closed: 'border-l-border-subtle',
};

const COLLECTIONS: Record<SentDocument, DocumentArchiveCollection> = {
  resume: 'resumes',
  cover_letter: 'coverLetters',
};

/** The first letters of a company, instead of a logo that would have to be downloaded. */
const initialsOf = (company: string): string =>
  (company.match(/[\p{L}\p{N}]+/gu) ?? [])
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');

function Fact({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <Icon aria-hidden="true" className="h-3 w-3 shrink-0" />
      {children}
    </span>
  );
}

export interface ApplicationCardProps {
  application: Application;
  isExpanded: boolean;
  onToggle: () => void;
  documentUrl: (collection: DocumentArchiveCollection, id: string) => string;
  /** While documents are being written, the Studio cannot take another position. */
  isStudioBusy: boolean;
  onAction: (action: ApplicationAction) => void;
  onWriteDocument: (document: SentDocument) => void;
  /** Its texts being put in English, or how that went. */
  english: EnglishRun | undefined;
  onPutInEnglish: () => void;
  /** Ends the writing of its standard form. */
  onStopRenewal: () => void;
  /** Its match being checked, or why that did not work. */
  matchRun: MatchRun | undefined;
  onCheckMatch: () => void;
  onStopMatch: () => void;
}

/** One application: where it stands, what was sent, and on request everything else. */
export function ApplicationCard(props: ApplicationCardProps) {
  const { application, isExpanded, onToggle, documentUrl, onAction } = props;
  const { posting, status, history } = application;
  const titleId = useId();
  const detailsId = useId();
  const showsSent = canHaveSent([...history, status]);
  const written = documentsOf(application);
  const matchText = application.match ? matchLabel(application.match) : '';
  const matchHeadingRef = useRef<HTMLHeadingElement>(null);
  const [matchAskedFor, setMatchAskedFor] = useState(0);

  // The details are there once this runs.
  useEffect(() => {
    if (matchAskedFor > 0) {
      matchHeadingRef.current?.focus({ preventScroll: true });
      matchHeadingRef.current?.scrollIntoView?.({ block: 'start' });
    }
  }, [matchAskedFor]);

  const showMatch = () => {
    if (!isExpanded) {
      onToggle();
    }
    setMatchAskedFor((times) => times + 1);
  };

  return (
    <article
      aria-labelledby={titleId}
      className={`@container rounded-xl border border-l-4 border-border-subtle bg-surface-panel p-3.5 transition hover:border-y-accent/40 hover:border-r-accent/40 ${
        EDGE_CLASS[situationOf(status)]
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 basis-60 gap-3">
          <span
            aria-hidden="true"
            className="hidden h-10 w-10 shrink-0 select-none items-center justify-center rounded-lg border border-border-subtle bg-surface-elevated text-xs font-semibold text-text-secondary @sm:flex"
          >
            {initialsOf(posting.company)}
          </span>
          <div className="min-w-0 space-y-1.5">
            <h3
              id={titleId}
              className="cursor-text select-text text-sm font-semibold leading-snug wrap-anywhere text-text-primary"
            >
              {posting.title || 'Untitled position'}
            </h3>
            <p className="flex cursor-text select-text flex-wrap items-center gap-x-3 gap-y-1 text-xs wrap-anywhere text-text-muted">
              <span className="font-medium text-text-secondary">{posting.company}</span>
              {posting.country && <Fact icon={MapPin}>{posting.country}</Fact>}
              {application.applied_at && (
                <Fact icon={CalendarDays}>{`Applied ${application.applied_at}`}</Fact>
              )}
              {matchText && (
                <button
                  type="button"
                  aria-describedby={titleId}
                  onClick={showMatch}
                  className="inline-flex cursor-pointer items-center gap-1 text-left underline decoration-border-subtle underline-offset-2 transition-colors hover:text-text-primary hover:decoration-current"
                >
                  <Scale aria-hidden="true" className="h-3 w-3 shrink-0" />
                  <span>
                    {matchText}
                    <span className="sr-only"> (show why)</span>
                  </span>
                </button>
              )}
            </p>
            <StatusPill status={status} before={history.slice(0, -1)} />
          </div>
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

      {written.length > 0 && (
        <ul className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-text-muted @sm:pl-13">
          {written.map((name) => (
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
              {showsSent && (
                <span className="cursor-text select-text">
                  {application.sent_documents.includes(name) ? 'Sent' : 'Not sent'}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {isExpanded && (
        <ApplicationDetailsPanel id={detailsId} matchHeadingRef={matchHeadingRef} {...props} />
      )}
    </article>
  );
}
