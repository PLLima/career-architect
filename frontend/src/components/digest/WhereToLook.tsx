import { ArrowLeft } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { StudioApiClient } from '../../api/client';
import type { Digest, DigestLook, DigestSource, DigestSources } from '../../api/digestTypes';
import { useFocusWhenGone } from '../../hooks/useFocusWhenGone';
import type { JobDigest } from '../../hooks/useJobDigest';
import { useServed } from '../../hooks/useServed';
import { useSourceSwitches } from '../../hooks/useSourceSwitches';
import { announce } from '../../utils/announce';
import { countOf } from '../../utils/countOf';
import { errorMessage } from '../../utils/errorMessage';
import { countOfJobs } from '../../utils/pastedLinks';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { AddSourceDialog } from './AddSourceDialog';
import { LoadState } from './LoadState';
import { RoutineSettings } from './RoutineSettings';
import type { SourcePart } from './sourceMeta';
import { SourcesPanel } from './SourcesPanel';

/** Asks before a list that a person added is forgotten. */
function RemoveSourceDialog({
  api,
  source,
  onRemoved,
  onClose,
}: {
  api: StudioApiClient;
  source: DigestSource;
  onRemoved: (lists: DigestSources) => void;
  onClose: () => void;
}) {
  const [isRemoving, setRemoving] = useState(false);
  const [error, setError] = useState('');
  const remove = async () => {
    setRemoving(true);
    setError('');
    try {
      onRemoved(await api.removeDigestSource(source.key));
    } catch (err) {
      setError(errorMessage(err, 'The change could not be saved.'));
      setRemoving(false);
    }
  };
  return (
    <ConfirmDialog
      title="Remove this list?"
      confirmLabel="Remove List"
      busy={isRemoving}
      onConfirm={() => void remove()}
      onCancel={onClose}
    >
      {error ||
        `The app no longer reads “${source.name}”. Jobs that you saved or added to Applications stay.`}
    </ConfirmDialog>
  );
}

/** Which lists the next look reads, in a sentence or two. */
function describeNextLook(
  lists: readonly DigestSource[],
  { reads_all: readsAll, lists: planned, lists_on: listsOn }: DigestLook,
): string {
  const used = lists.filter((source) => source.is_on);
  const fitting = used.filter((source) => source.is_wanted).length;
  const all = countOf(used.length, 'list');
  if (used.length === 0) {
    return 'No list is in use, so a look cannot find anything.';
  }
  if (readsAll || fitting === used.length) {
    // The service plans fewer lists than there are when some of them have to wait.
    const waits =
      readsAll && planned < listsOn
        ? ' Some sites want long pauses, so their lists take turns.'
        : '';
    return `The next look reads ${used.length === 1 ? 'the one list' : `all ${all}`} in use.${waits}`;
  }
  return fitting === 0
    ? `None of the ${all} in use fits your countries and fields of work, so the next look only reads a few of them in turn.`
    : `Of the ${all} in use, ${fitting.toLocaleString('en-US')} ${fitting === 1 ? 'fits' : 'fit'} your countries and fields of work: the next look reads ${fitting === 1 ? 'it' : 'these'}, and a few of the others in turn.`;
}

interface WhereToLookProps {
  api: StudioApiClient;
  digest: Digest;
  jobDigest: Pick<JobDigest, 'replace' | 'load' | 'look'>;
  /** The part of the lists that is shown first. */
  startsWith: SourcePart;
  /** Whether somebody was just adding a list when the app ended. */
  startsAdding: boolean;
  onBack: () => void;
}

/** When the app looks for jobs by itself, and which lists it reads then. */
export function WhereToLook({
  api,
  digest,
  jobDigest: { replace, load, look },
  startsWith,
  startsAdding,
  onBack,
}: WhereToLookProps) {
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const addRef = useRef<HTMLButtonElement | null>(null);
  const lists = useServed(
    useCallback((signal: AbortSignal) => api.fetchDigestSources(signal), [api]),
    'The lists could not be loaded.',
  );
  const { replace: showLists, load: loadLists } = lists;

  // The number of lists that the next look reads is part of the digest, which is shown again
  // when somebody leaves.
  const hasChanged = useRef(false);
  const show = useCallback(
    (next: DigestSources) => {
      hasChanged.current = true;
      showLists(next);
    },
    [showLists],
  );
  const switches = useSourceSwitches(api, show);
  const settled = useRef(switches.settled);
  useEffect(
    () => () => {
      void settled.current().then(() => (hasChanged.current ? load() : undefined));
    },
    [load],
  );

  const [dialog, setDialog] = useState<'add' | DigestSource | null>(startsAdding ? 'add' : null);
  const [checking, setChecking] = useState<ReadonlySet<string>>(new Set());
  const [checkProblem, setCheckProblem] = useState<{ key: string; message: string } | null>(null);
  const checks = useRef(new Set<AbortController>());
  useEffect(() => {
    const running = checks.current;
    return () => running.forEach((controller) => controller.abort());
  }, []);

  useEffect(() => {
    if (!startsAdding) {
      titleRef.current?.focus();
    }
  }, [startsAdding]);
  // A look that ends has read the lists once more.
  const wasLooking = useRef(look.isRunning);
  useEffect(() => {
    if (wasLooking.current && !look.isRunning) {
      void loadLists();
    }
    wasLooking.current = look.isRunning;
  }, [look.isRunning, loadLists]);

  const checkAgain = async ({ key, name }: DigestSource) => {
    const own = new AbortController();
    checks.current.add(own);
    setCheckProblem(null);
    setChecking((now) => new Set([...now, key]));
    try {
      const { read, message } = await api.checkDigestSource(key, own.signal);
      announce(message || `${name}: ${countOfJobs(read)} read.`);
    } catch (err) {
      if (!own.signal.aborted) {
        setCheckProblem({ key, message: errorMessage(err, 'This list could not be read.') });
      }
    }
    checks.current.delete(own);
    if (!own.signal.aborted) {
      setChecking((now) => new Set([...now].filter((other) => other !== key)));
      // What was found is kept with the list, also when it could not be read.
      hasChanged.current = true;
      await loadLists();
    }
  };
  const finish = (next: DigestSources, done: string) => {
    show(next);
    setDialog(null);
    announce(done);
  };
  // The button that opened the dialog can be gone with its list, or was never there.
  useFocusWhenGone(dialog !== null, addRef);

  return (
    <div className="space-y-5">
      <header className="space-y-3 border-b border-border-subtle pb-3">
        <button type="button" onClick={onBack} className={secondaryButtonClass}>
          <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
          Back to Job Digest
        </button>
        <div className="space-y-1">
          <h2
            ref={titleRef}
            tabIndex={-1}
            className="cursor-text select-text text-base font-semibold text-text-primary outline-none"
          >
            Where and When to Look
          </h2>
          <p className="max-w-3xl cursor-text select-text text-xs leading-relaxed wrap-anywhere text-text-muted">
            The app reads public lists of open jobs, slowly and within the rules of each site. A
            change counts from the next look on, and a list that was read within the last hour is not
            read again.
            {lists.value &&
              ` ${describeNextLook(
                lists.value.sources.map((source) => ({ ...source, is_on: switches.isOn(source) })),
                digest.look,
              )}`}
          </p>
        </div>
      </header>

      <RoutineSettings api={api} routine={digest.look} replace={replace} />
      {lists.error && <LoadState error={lists.error} loading="" onRetry={() => void loadLists()} />}
      {lists.value ? (
        <SourcesPanel
          lists={lists.value}
          switches={switches}
          startsWith={startsWith}
          checking={checking}
          checkProblem={checkProblem}
          addRef={addRef}
          onAdd={() => setDialog('add')}
          onCheck={(source) => void checkAgain(source)}
          onRemove={setDialog}
        />
      ) : (
        !lists.error && <LoadState error="" loading="Loading the lists..." onRetry={() => {}} />
      )}

      {dialog &&
        createPortal(
          dialog === 'add' ? (
            <AddSourceDialog
              api={api}
              sources={lists.value?.sources ?? []}
              onAdded={(next) => finish(next, 'List added.')}
              onClose={() => {
                setDialog(null);
                // It can have been stored in the moment in which somebody closed the form.
                void loadLists();
              }}
            />
          ) : (
            <RemoveSourceDialog
              api={api}
              source={dialog}
              onRemoved={(next) => finish(next, 'List removed.')}
              onClose={() => setDialog(null)}
            />
          ),
          document.body,
        )}
    </div>
  );
}
