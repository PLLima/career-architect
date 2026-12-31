import { Plus, SearchCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { DigestSource, DigestSources, ListCheck } from '../../api/digestTypes';
import { useKeptDraft } from '../../hooks/useKeptDraft';
import { type Check, checkLink, checkOptional } from '../../utils/contactChecks';
import { errorMessage } from '../../utils/errorMessage';
import { DIGEST_DRAFT_KEY } from '../../utils/workKeys';
import { CheckedField } from '../ui/CheckedField';
import { FormDialog } from '../ui/FormDialog';
import { RestoredDraftNote } from '../ui/RestoredDraftNote';
import { ListCheckResult } from './ListCheckResult';

const MAX_NAME_CHARS = 100;
const checkListName = checkOptional(MAX_NAME_CHARS);

/** A complete web address that no list has yet. */
const checkAddress =
  (sources: readonly DigestSource[]): Check =>
  (raw) => {
    const checked = checkLink(raw);
    const twin = sources.find(({ url }) => url === checked.value);
    return checked.value === ''
      ? { error: 'Enter the web address of the list.' }
      : twin
        ? { error: `This list is there already: “${twin.name}”.` }
        : checked;
  };

interface AddSourceDialogProps {
  api: StudioApiClient;
  sources: readonly DigestSource[];
  onAdded: (lists: DigestSources) => void;
  onClose: () => void;
}

/**
 * Adds a list of jobs by its address, in two steps: the app reads it once and says what it found,
 * and then a person decides whether to add it.
 */
export function AddSourceDialog({ api, sources, onAdded, onClose }: AddSourceDialogProps) {
  const { draft, edit, isChanged, isRestored, forget } = useKeptDraft({
    key: DIGEST_DRAFT_KEY,
    kind: 'source',
    id: '',
    usual: { url: '', name: '' },
  });
  const [check, setCheck] = useState<ListCheck | null>(null);
  const [step, setStep] = useState<'checking' | 'adding' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reading = useRef<AbortController | null>(null);
  useEffect(() => () => reading.current?.abort(), []);

  /** Does one step, which closing the dialog ends. */
  const work = async (
    next: 'checking' | 'adding',
    act: (url: string, signal: AbortSignal) => Promise<void>,
  ) => {
    const own = new AbortController();
    reading.current = own;
    setStep(next);
    setError(null);
    try {
      await act(checkLink(draft.url).value ?? draft.url, own.signal);
    } catch (err) {
      if (!own.signal.aborted) {
        setError(errorMessage(err, 'This list could not be read.'));
      }
    }
    if (!own.signal.aborted) {
      setStep(null);
    }
  };
  const checkList = () =>
    work('checking', async (url, signal) => {
      const found = await api.checkNewList(url, signal);
      if (!signal.aborted) {
        setCheck(found);
        // What somebody typed is never replaced.
        edit((now) => (now.name.trim() ? {} : { name: found.name.slice(0, MAX_NAME_CHARS) }));
      }
    });
  const addList = () =>
    work('adding', async (url, signal) => {
      const lists = await api.addDigestSource({ url, name: draft.name.trim() }, signal);
      if (!signal.aborted) {
        forget();
        onAdded(lists);
      }
    });

  return (
    <FormDialog
      title="Add a List"
      description="Paste the address of a page that lists open jobs, such as the career page of an employer or a search on a job site with your filters."
      widthClass="max-w-xl"
      saveLabel={check ? 'Add List' : 'Check This List'}
      saveIcon={check ? Plus : SearchCheck}
      isSaving={false}
      // Closing ends the reading.
      waitsFor={
        step === 'checking'
          ? 'Reading the list. This can take a minute…'
          : step === 'adding'
            ? 'Adding the list. This can take a minute…'
            : undefined
      }
      error={error}
      isChanged={isChanged}
      onSave={() => void (check ? addList() : checkList())}
      onClose={() => {
        forget();
        onClose();
      }}
    >
      {isRestored && <RestoredDraftNote />}
      <CheckedField
        label="Web address"
        value={draft.url}
        check={checkAddress(sources)}
        inputMode="url"
        placeholder="https://example.com/careers"
        required
        onChange={(url) => {
          // What was found is about another address, unless leaving the field only completed it.
          if (checkLink(url).value !== checkLink(draft.url).value) {
            reading.current?.abort();
            setStep(null);
            setCheck(null);
          }
          edit({ url });
        }}
      />
      <div role="status" className="empty:hidden">
        {check && <ListCheckResult check={check} />}
      </div>
      {check ? (
        <CheckedField
          label="Name (optional)"
          value={draft.name}
          check={checkListName}
          placeholder="Example Company"
          onChange={(name) => edit({ name })}
        />
      ) : (
        <p className="cursor-text select-text text-[11px] leading-relaxed text-text-muted">
          The app reads this page once and says what it found. Nothing is added before you decide.
        </p>
      )}
    </FormDialog>
  );
}
