import { Eye, FileText, Mail } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import type { ArchivedDocument } from '../../api/profileTypes';
import { initialsOf } from '../../utils/initials';
import { StatusPill } from '../applications/StatusPill';
import { primaryButtonClass } from '../ui/dialogButtons';
import { EntryCard } from '../ui/EntryCard';
import { OpenLinkButton } from '../ui/OpenLinkButton';
import { DocumentFacts } from './DocumentFacts';
import { cleanName, documentTitle, documentTone } from './documentBrowse';

interface DocumentRowProps {
  doc: ArchivedDocument;
  /** Where its PDF opens; empty without one. */
  pdfOpenUrl: string;
  /** Shows it in the app; left out for a document without a page to show. */
  onPreview?: () => void;
  /** The smaller buttons, next to these. */
  controls: ReactNode;
}

/** One saved document in the list: whom it is for, and where its applications stand. */
export function DocumentRow({ doc, pdfOpenUrl, onPreview, controls }: DocumentRowProps) {
  const titleId = useId();
  const Icon = doc.collection === 'coverLetters' ? Mail : FileText;
  const subject = doc.target_role || 'document';
  return (
    <EntryCard
      titleId={titleId}
      title={documentTitle(doc)}
      tone={documentTone(doc)}
      mark={initialsOf(cleanName(doc.target_company)) || <Icon className="h-4.5 w-4.5" />}
      facts={<DocumentFacts doc={doc} />}
      pills={
        doc.applications.length > 0 &&
        doc.applications.map((application) => (
          <StatusPill key={application.id} status={application} />
        ))
      }
      actions={
        <>
          {onPreview && (
            <button
              type="button"
              aria-label={`Preview: ${subject}`}
              onClick={onPreview}
              className={primaryButtonClass}
            >
              <Eye aria-hidden="true" className="h-3.5 w-3.5" />
              Preview
            </button>
          )}
          {pdfOpenUrl && (
            <OpenLinkButton href={pdfOpenUrl} label="Open PDF" subject={subject} large />
          )}
          {controls}
        </>
      }
    />
  );
}
