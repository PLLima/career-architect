import {
  AlertCircle,
  CheckCircle2,
  FolderGit2,
  Link2,
  Loader2,
  type LucideIcon,
  X,
} from 'lucide-react';
import { type RefObject, useId, useRef, useState } from 'react';
import { useFocusWhenGone } from '../hooks/useFocusWhenGone';
import { countOf } from '../utils/countOf';
import { compactLinkLabel } from '../utils/displayLinks';
import {
  type LinkReader,
  type LinkRow,
  type linkRows,
  countOfJobs,
  listInsteadOfPosting,
} from '../utils/pastedLinks';
import type { ListedJobs } from '../utils/quotedPages';
import { smallButtonClass } from './ui/dialogButtons';

/** The person decides: the page can be a posting in a form that nobody has seen yet. */
const NO_POSTING_HINT =
  'This page does not look like the posting of a job. It is used as it is: check its text, or ' +
  'paste the link of the job itself.';

const countCharacters = (text: string): string =>
  `${text.length.toLocaleString('en-US')} ${text.length === 1 ? 'character' : 'characters'}`;

/** How much of a list was read, and how to get the part that matters when it is not all. */
function describeList({ read, total, isWhole, isUnfiltered }: ListedJobs): string {
  const count = `${read.toLocaleString('en-US')}${total ? ` of ${total.toLocaleString('en-US')}` : ''}`;
  const said = isWhole
    ? `List of ${countOfJobs(read)}, all read`
    : `Only the first ${count} jobs of this list were read`;
  if (isUnfiltered) {
    return `${said}. The app cannot use the filters of this link.`;
  }
  return isWhole
    ? said
    : `${said}. Filter the list on its site, and paste the new address here.`;
}

/** What came of a link, in a sentence. */
function describe({ state, repository }: LinkRow, needsPosting?: boolean): string {
  switch (state?.phase) {
    case 'reading':
      return 'Reading the page...';
    case 'read':
    case 'inText': {
      const { text, isCut, jobs, hasNoPosting } = state.page;
      const isRead = state.phase === 'read';
      if (jobs) {
        // One that already stands in the text is used with it.
        return needsPosting && isRead ? listInsteadOfPosting(jobs) : describeList(jobs);
      }
      if (needsPosting && hasNoPosting) {
        return NO_POSTING_HINT;
      }
      if (isCut) {
        return `The page is long: only its first ${countCharacters(text)} ${
          isRead ? 'were read' : 'are in the field'
        }. Paste what is missing.`;
      }
      return isRead ? `${countCharacters(text)} read` : 'The text of the page is in the field.';
    }
    case 'imported':
      return 'Imported from GitHub';
    case 'failed':
      return state.problem;
    default:
      return repository
        ? 'This is a repository. Import it from GitHub to use its description and README.'
        : 'Not read yet';
  }
}

const ICONS: Partial<Record<string, { icon: LucideIcon; look: string }>> = {
  reading: { icon: Loader2, look: 'animate-spin text-text-muted' },
  read: { icon: CheckCircle2, look: 'text-success' },
  inText: { icon: CheckCircle2, look: 'text-success' },
  imported: { icon: CheckCircle2, look: 'text-success' },
  failed: { icon: AlertCircle, look: 'text-danger' },
};

interface PastedLinksProps {
  /** What `linkRows` finds in the text of the field. */
  found: ReturnType<typeof linkRows>;
  links: LinkReader;
  /** The field with the links, where the keyboard goes on when a button is gone. */
  field: RefObject<HTMLElement | null>;
  disabled?: boolean;
  /** Imports a repository on GitHub, which is not read as a page. */
  onImport?: (repository: string) => void;
  /** Whether the field is about one job, so that a list of jobs is of no use. */
  needsPosting?: boolean;
}

function Row({
  row,
  links,
  field,
  disabled,
  onImport,
  needsPosting,
}: { row: LinkRow } & Omit<PastedLinksProps, 'found'>) {
  const { url, state, repository, isTyped } = row;
  const [isOpen, setOpen] = useState(false);
  const textId = useId();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const label = compactLinkLabel(url);
  const page = state && 'page' in state ? state.page : undefined;
  const title = page?.title ?? '';
  const isDoubtful = needsPosting && (page?.jobs !== undefined || page?.hasNoPosting);
  const { icon: Icon, look } = isDoubtful
    ? { icon: AlertCircle, look: 'text-warning' }
    : (ICONS[state?.phase ?? ''] ?? {
        icon: repository ? FolderGit2 : Link2,
        look: 'text-text-muted',
      });
  const isShown = state?.phase === 'read' && isOpen;

  // One button that says what comes next, so that it keeps the focus while the page is read.
  const action = {
    unread: repository
      ? { name: 'Import from GitHub', run: () => onImport?.(repository) }
      : { name: 'Read This Link', run: () => links.read(url) },
    reading: { name: 'Stop', run: () => links.stop(url) },
    read: { name: isOpen ? 'Hide Text' : 'Show Text', run: () => setOpen(!isOpen) },
    failed: { name: 'Try Again', run: () => links.read(url) },
    inText: null,
    imported: null,
  }[state?.phase ?? 'unread'];
  useFocusWhenGone(action !== null, field);

  return (
    <li className="space-y-2 rounded-xl border border-border-subtle bg-surface-elevated p-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-40 items-start gap-2">
          <Icon aria-hidden="true" className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${look}`} />
          <div className="min-w-0 flex-1 text-[11px] leading-4 wrap-anywhere">
            {title && (
              <p className="cursor-text select-text text-xs font-medium text-text-primary">
                {title}
              </p>
            )}
            <a
              href={url}
              title={url}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded text-accent underline underline-offset-2 hover:opacity-80"
            >
              {label}
            </a>
            {page?.readAt && (
              <p className="cursor-text select-text text-text-muted">
                {page.jobs ? 'The jobs were read at:' : 'Read on the page of the job itself:'}{' '}
                <a
                  href={page.readAt}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded text-accent underline underline-offset-2 hover:opacity-80"
                >
                  {compactLinkLabel(page.readAt)}
                </a>
              </p>
            )}
            {/* It is there from the start, so that each change is read out. */}
            <p
              role="status"
              className={`cursor-text select-text ${
                state?.phase === 'failed' ? 'text-danger' : 'text-text-muted'
              }`}
            >
              {describe(row, needsPosting)}
            </p>
          </div>
        </div>
        {(action || state?.phase === 'read') && (
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {action && (
              <button
                ref={buttonRef}
                type="button"
                aria-label={`${action.name}: ${title || label}`}
                aria-expanded={state?.phase === 'read' ? isOpen : undefined}
                aria-controls={isShown ? textId : undefined}
                disabled={disabled && state?.phase !== 'read'}
                onClick={(event) => {
                  // The second click of a double click would stop what the first one started.
                  if (event.detail < 2) {
                    action.run();
                  }
                }}
                className={smallButtonClass}
              >
                {action.name}
              </button>
            )}
            {state?.phase === 'read' && links.remove && (
              <button
                type="button"
                aria-label={`Remove: ${title || label}`}
                disabled={disabled}
                onClick={() => {
                  links.remove?.(url);
                  setOpen(false);
                  // The link is offered again as long as it stands in the text.
                  (isTyped ? buttonRef : field).current?.focus();
                }}
                className={smallButtonClass}
              >
                <X aria-hidden="true" className="h-3 w-3" />
                Remove
              </button>
            )}
          </div>
        )}
      </div>
      {isShown && (
        <div
          id={textId}
          role="region"
          aria-label={`Text of ${title || label}`}
          // Scrolled with the keyboard.
          tabIndex={0}
          className="max-h-56 cursor-text select-text overflow-y-auto whitespace-pre-wrap rounded-lg border border-border-subtle bg-surface-base p-2.5 text-[11px] leading-relaxed text-text-secondary wrap-anywhere"
        >
          {state.page.text}
        </div>
      )}
    </li>
  );
}

/**
 * The links in the text of a field, each with a button that reads its page, and what came of
 * it. Nothing is opened before somebody asks for it.
 */
export function PastedLinks({ found: { rows, waiting }, ...props }: PastedLinksProps) {
  if (rows.length === 0) {
    return null;
  }
  return (
    <div className="space-y-1.5 pt-1">
      <ul aria-label="Links in the text" className="space-y-1.5">
        {rows.map((row) => (
          <Row key={row.url} row={row} {...props} />
        ))}
      </ul>
      {waiting > 0 && (
        <p className="cursor-text select-text text-[11px] text-text-muted">
          {countOf(waiting, 'more link is', 'more links are')} offered once one of these is read or
          taken out of the text.
        </p>
      )}
    </div>
  );
}
