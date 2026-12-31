import {
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  MapPin,
  Save,
  SlidersHorizontal,
  Type,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { StudioApiClient } from '../../api/client';
import type { Digest, WantedLevel } from '../../api/digestTypes';
import { useFocusWhenGone } from '../../hooks/useFocusWhenGone';
import { useKeptDraft } from '../../hooks/useKeptDraft';
import { announce } from '../../utils/announce';
import { countOf } from '../../utils/countOf';
import { errorMessage } from '../../utils/errorMessage';
import { listOf } from '../../utils/listOf';
import { AGES } from '../../utils/wantedNumbers';
import { DIGEST_DRAFT_KEY } from '../../utils/workKeys';
import { CollapsibleFields } from '../ui/CollapsibleFields';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { primaryButtonClass, secondaryButtonClass } from '../ui/dialogButtons';
import { ListField } from '../ui/ListField';
import { RestoredDraftNote } from '../ui/RestoredDraftNote';
import { Checkboxes } from './Checkboxes';
import { WANTED_LEVEL_LABELS, WORKPLACE_LABELS, optionsOf } from './digestMeta';
import { FieldChapters } from './FieldChapters';
import { FollowChoice } from './FollowChoice';
import { MoreWishes, Wish } from './MoreWishes';
import { PlacesField } from './PlacesField';
import { type WantedDraft, chosenOf, draftOf, isWantedDraft, settingsOf } from './wantedDraft';
import { type WishPart, isDetail } from './wishParts';
import { WordsField } from './WordsField';

const AGE_OPTIONS = [
  { value: '', label: 'Any time' },
  ...AGES.map((days) => ({
    value: String(days),
    label: days === 1 ? 'Since yesterday' : `In the last ${countOf(days, 'day')}`,
  })),
];

/** How many of the seldom needed wishes are in use. */
const countDetails = (draft: WantedDraft): number =>
  [
    draft.contracts.length > 0,
    draft.hours.length > 0,
    draft.pay.amount,
    draft.starts.first || draft.starts.last,
    draft.lasts.least || draft.lasts.most,
    draft.experience,
    draft.onlyMyLanguages,
    draft.needsPermit,
    draft.notAt.words.length > 0 || draft.notAt.typed,
  ].filter(Boolean).length;

interface GroupProps {
  title: string;
  icon: LucideIcon;
  children: ReactNode;
}

/** Wishes that belong together. */
function Group({ title, icon: Icon, children }: GroupProps) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="space-y-4 rounded-xl border border-border-subtle bg-surface-panel p-4"
    >
      <h3
        id={id}
        className="flex cursor-text select-text items-center gap-2 text-sm font-semibold text-text-primary"
      >
        <Icon aria-hidden="true" className="h-4 w-4 text-accent" />
        {title}
      </h3>
      {children}
    </section>
  );
}

interface WantedPanelProps {
  api: StudioApiClient;
  digest: Digest;
  /** The part that somebody came for. */
  goesTo: { part: WishPart } | null;
  /** Where the buttons to save stand, below everything that is scrolled. */
  footer: HTMLElement | null;
  replace: (digest: Digest) => void;
}

/** What a person looks for: by itself what the Career Database says, or their own choice. */
export function WantedPanel({ api, digest, goesTo, footer, replace }: WantedPanelProps) {
  const { defaults, fields } = digest;
  const formId = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const saveRef = useRef<HTMLButtonElement | null>(null);
  const { draft, edit, isChanged, isRestored, settle, discard, forget } =
    useKeptDraft<WantedDraft>({
      key: DIGEST_DRAFT_KEY,
      kind: 'wanted',
      id: '',
      usual: draftOf(digest),
      isReadable: isWantedDraft,
    });
  const [isSaving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [isAsking, setAsking] = useState(false);
  // The button to discard goes with the changes.
  useFocusWhenGone(isAsking, saveRef);

  useEffect(() => {
    if (goesTo) {
      const part = formRef.current?.querySelector(`[data-part="${goesTo.part}"]`);
      const field =
        part?.querySelector<HTMLElement>('input:checked') ??
        part?.querySelector<HTMLElement>('input, button');
      part?.scrollIntoView?.({ block: 'center' });
      field?.focus({ preventScroll: true });
    }
  }, [goesTo]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const next = await api.updateDigestSettings(settingsOf(draft, digest));
      forget();
      settle(draft, draftOf(next));
      replace(next);
      announce('Saved. The found jobs follow your choices.');
    } catch (err) {
      setError(errorMessage(err, 'The change could not be saved.'));
    }
    setSaving(false);
  };

  // A field can be gone since it was chosen, such as one of a focus area.
  const chosenFields = chosenOf(
    fields.map(({ key }) => key),
    draft.fields,
  );
  const nameOf = (key: string) => fields.find((field) => field.key === key)?.name ?? key;
  const levelNames = (levels: readonly WantedLevel[]) =>
    listOf(levels.map((level) => WANTED_LEVEL_LABELS[level].toLowerCase()));
  const hasWords = draft.alwaysFit.words.length > 0 || draft.alwaysFit.typed.trim() !== '';
  const details = countDetails(draft);

  return (
    <form
      ref={formRef}
      id={formId}
      aria-label="What You Look For"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isSaving) {
          void save();
        }
      }}
      className="space-y-4"
    >
      <p className="max-w-3xl cursor-text select-text text-xs leading-relaxed text-text-secondary">
        A job is left out only for what it says. When it does not say something that you ask for,
        such as its pay, it stays on the list with a note. What you save here counts at once for
        the jobs that were found already, and for every next look.
      </p>
      {isRestored && isChanged && <RestoredDraftNote toDrop="select Discard Changes" />}
      <Group title="Work" icon={BriefcaseBusiness}>
        <div data-part="fields" className="scroll-mt-4">
          <FollowChoice
            label="Fields of work"
            follows={draft.followsFields}
            followed={
              defaults.fields.length > 0
                ? `Now: ${listOf(defaults.fields.map(nameOf))}.`
                : 'Now: none, because it has no active focus area yet.'
            }
            error={
              chosenFields.length > 0 || hasWords
                ? undefined
                : 'Choose at least one field of work, or enter a word that always fits.'
            }
            onChange={(followsFields) => edit({ followsFields })}
          >
            <FieldChapters
              fields={fields}
              chosen={chosenFields}
              onChange={(chosen) => edit({ fields: chosen })}
            />
          </FollowChoice>
        </div>
        <div data-part="levels" className="scroll-mt-4">
          <FollowChoice
            label="Kinds of jobs"
            follows={draft.followsLevels}
            followed={`Now: ${levelNames(defaults.levels)}.`}
            error={draft.levels.length > 0 ? undefined : 'Choose at least one kind of job.'}
            onChange={(followsLevels) => edit({ followsLevels })}
          >
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <Checkboxes
                look="cards"
                options={optionsOf(WANTED_LEVEL_LABELS)}
                chosen={draft.levels}
                onChange={(levels) => edit({ levels })}
              />
            </div>
          </FollowChoice>
        </div>
      </Group>
      <Group title="Where" icon={MapPin}>
        <div data-part="places" className="scroll-mt-4">
          <PlacesField api={api} value={draft.places} onChange={(places) => edit({ places })} />
        </div>
      </Group>
      <div className="grid gap-4 md:grid-cols-2">
        <Group title="Workplace" icon={Building2}>
          <Wish
            part="workplace"
            label="Where the work is done"
            hint="Without a choice, all of them fit."
          >
            <div className="flex flex-wrap gap-2">
              <Checkboxes
                look="cards"
                options={optionsOf(WORKPLACE_LABELS)}
                chosen={draft.workplaces}
                onChange={(workplaces) => edit({ workplaces })}
              />
            </div>
          </Wish>
        </Group>
        <Group title="How Recent" icon={CalendarClock}>
          <div data-part="posted" className="scroll-mt-4">
            <ListField
              label="Posted"
              value={draft.postedWithin}
              options={AGE_OPTIONS}
              onChange={(postedWithin) => edit({ postedWithin })}
            />
          </div>
        </Group>
      </div>
      <Group title="Words of the Title" icon={Type}>
        <div data-part="words" className="grid scroll-mt-4 items-start gap-4 md:grid-cols-2">
          <WordsField
            label="Words that always fit"
            value={draft.alwaysFit}
            opposite={{ words: draft.neverFit.words, name: 'words that never fit' }}
            placeholder="summer analyst"
            hint="A job with one of them in its title fits, whatever its field of work is."
            onChange={(change) => edit((now) => ({ alwaysFit: change(now.alwaysFit) }))}
          />
          <WordsField
            label="Words that never fit"
            value={draft.neverFit}
            opposite={{ words: draft.alwaysFit.words, name: 'words that always fit' }}
            placeholder="sales"
            hint="Press Enter or a comma after each word or expression."
            onChange={(change) => edit((now) => ({ neverFit: change(now.neverFit) }))}
          />
        </div>
      </Group>
      <CollapsibleFields
        title={details > 0 ? `More (${details} in use)` : 'More'}
        detail="Contract, working hours, pay, start, length, experience, languages, and companies"
        icon={SlidersHorizontal}
        startsOpen={details > 0 || (goesTo !== null && isDetail(goesTo.part))}
      >
        <MoreWishes draft={draft} edit={edit} />
      </CollapsibleFields>

      {footer &&
        createPortal(
          <div className="border-t border-border-subtle bg-surface-panel px-4 py-2.5 sm:px-6">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-end gap-2">
              {error ? (
                <p
                  role="alert"
                  className="mr-auto min-w-0 cursor-text select-text text-xs wrap-anywhere text-danger"
                >
                  {error}
                </p>
              ) : (
                <p className="mr-auto cursor-text select-text text-xs text-text-muted">
                  {isChanged ? 'Your changes are not saved yet.' : 'Everything is saved.'}
                </p>
              )}
              {isChanged && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setAsking(true)}
                  className={secondaryButtonClass}
                >
                  Discard Changes
                </button>
              )}
              <button
                ref={saveRef}
                type="submit"
                form={formId}
                aria-disabled={isSaving}
                className={`${primaryButtonClass} aria-disabled:opacity-45`}
              >
                <Save aria-hidden="true" className="h-3.5 w-3.5" />
                {isSaving ? 'Saving...' : 'Save Choices'}
              </button>
            </div>
          </div>,
          footer,
        )}
      {isAsking &&
        createPortal(
          <ConfirmDialog
            title="Discard your changes?"
            confirmLabel="Discard"
            onConfirm={() => {
              discard();
              setError('');
              setAsking(false);
            }}
            onCancel={() => setAsking(false)}
          >
            The form goes back to what you saved last.
          </ConfirmDialog>,
          document.body,
        )}
    </form>
  );
}
