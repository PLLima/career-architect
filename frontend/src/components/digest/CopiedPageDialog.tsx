import { ClipboardPaste, Loader2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { CopiedPageResult, Digest, SearchSite } from '../../api/digestTypes';
import { type PageText, siteOf } from '../../utils/copiedPage';
import { countOf } from '../../utils/countOf';
import { errorMessage } from '../../utils/errorMessage';
import { countOfJobs } from '../../utils/pastedLinks';
import { commandKey } from '../../utils/platform';
import { primaryButtonClass, secondaryButtonClass } from '../ui/dialogButtons';
import { DialogFrame } from '../ui/DialogFrame';
import { ListField } from '../ui/ListField';
import { PasteField } from './PasteField';

const describeResult = ({ read, added, known, left_out: left }: CopiedPageResult): string =>
  read === 0
    ? 'No jobs were found on this page.'
    : `${countOfJobs(read)} ${read === 1 ? 'was' : 'were'} read: ${added} new, ${known} found before, and ${left} left out because of what you look for.`;

interface CopiedPageDialogProps {
  api: StudioApiClient;
  sites: readonly SearchSite[];
  replace: (digest: Digest) => void;
  onShowNew: () => void;
  onClose: () => void;
}

/** Finds the jobs in a page that somebody copied. The page itself is never shown. */
export function CopiedPageDialog({
  api,
  sites,
  replace,
  onShowNew,
  onClose,
}: CopiedPageDialogProps) {
  const formId = useId();
  const [pasted, setPasted] = useState<PageText | null>(null);
  // Another number starts the field again, without what was wrong with the last page.
  const [fieldNumber, setFieldNumber] = useState(0);
  const [site, setSite] = useState('');
  const [isReading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<CopiedPageResult | null>(null);

  const paste = (page: PageText) => {
    setPasted(page);
    setSite(siteOf(page.html, sites));
    setResult(null);
    setError('');
  };

  const read = async () => {
    setReading(true);
    setError('');
    setResult(null);
    try {
      const found = await api.readCopiedPage({ html: '', text: '', ...pasted, source: site });
      replace(found.digest);
      setResult(found);
      setPasted(null);
      setFieldNumber((number) => number + 1);
    } catch (err) {
      setError(errorMessage(err, 'This page could not be read.'));
    } finally {
      setReading(false);
    }
  };

  return (
    <DialogFrame
      title="Paste a Copied Page"
      description={`Scroll to the end of the list in your browser, so that every job is loaded. Select the whole page with ${commandKey()}+A, copy it with ${commandKey()}+C, and paste it here.`}
      widthClass="max-w-xl"
      closeLabel="Close dialog"
      canClose={!isReading}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            disabled={isReading}
            onClick={onClose}
            className={secondaryButtonClass}
          >
            Close
          </button>
          <button type="submit" form={formId} disabled={isReading} className={primaryButtonClass}>
            {isReading ? (
              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ClipboardPaste aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            {isReading ? 'Reading...' : 'Find Jobs'}
          </button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void read();
        }}
        className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4"
      >
        {error && (
          <p
            role="alert"
            className="cursor-text select-text rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs wrap-anywhere text-danger"
          >
            {error}
          </p>
        )}
        <PasteField key={fieldNumber} pasted={pasted} onPaste={paste} />
        <ListField
          label="Where it is from"
          value={site}
          options={[
            { value: '', label: 'Another site' },
            ...[...sites]
              .sort((one, other) => one.name.localeCompare(other.name))
              .map(({ key, name }) => ({ value: key, label: name })),
          ]}
          searchLabel="Search sites"
          onChange={setSite}
        />
        <p className="cursor-text select-text text-[11px] leading-relaxed text-text-muted">
          The page is read on this computer, and only the jobs in it are kept. On split-pane
          portals, every loaded card is read, while only the currently open job has its full
          description on the page. Jobs you do nothing with are deleted 60 days after you paste
          them.
        </p>
        <div role="status">
          {result && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-surface-base px-3 py-2.5 text-xs">
              <p className="min-w-0 flex-1 basis-60 cursor-text select-text text-text-primary">
                {describeResult(result)}
              </p>
              {result.added > 0 && (
                <button type="button" onClick={onShowNew} className={secondaryButtonClass}>
                  Show {countOf(result.added, 'New Job')}
                </button>
              )}
            </div>
          )}
        </div>
      </form>
    </DialogFrame>
  );
}
