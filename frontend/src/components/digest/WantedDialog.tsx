import type { Digest, DigestSettings, WantedLevel } from '../../api/digestTypes';
import { useKeptDraft } from '../../hooks/useKeptDraft';
import { listOf } from '../../utils/listOf';
import { MAX_WORDS_TEXT, findWordError, wordsIn } from '../../utils/wantedWords';
import { CheckedArea } from '../ui/CheckedField';
import { choiceCardClass } from '../ui/choiceCard';
import { FormDialog } from '../ui/FormDialog';
import { RestoredDraftNote } from '../ui/RestoredDraftNote';
import { CountriesField } from './CountriesField';
import { WANTED_LEVELS, WANTED_LEVEL_LABELS } from './digestMeta';
import { OwnChoice } from './OwnChoice';
import { DIGEST_DRAFT_KEY } from '../../utils/workKeys';

interface WantedDraft {
  starts_by_itself: boolean;
  followsFields: boolean;
  fields: string[];
  followsLevels: boolean;
  levels: string[];
  countries: string[];
  /** One on each line. */
  also: string;
  never: string;
}

interface WantedDialogProps {
  digest: Digest;
  isSaving: boolean;
  error: string | null;
  onSave: (settings: DigestSettings) => void;
  onClose: () => void;
}

/** What a person looks for: by itself what the Career Database says, or their own choice. */
export function WantedDialog({ digest, isSaving, error, onSave, onClose }: WantedDialogProps) {
  const { settings, defaults, fields } = digest;
  const { draft, edit, isChanged, isRestored, forget } = useKeptDraft<WantedDraft>({
    key: DIGEST_DRAFT_KEY,
    kind: 'wanted',
    id: '',
    usual: {
      starts_by_itself: settings.starts_by_itself,
      followsFields: settings.fields === null,
      fields: settings.fields ?? defaults.fields,
      followsLevels: settings.levels === null,
      levels: settings.levels ?? defaults.levels,
      countries: settings.places.map(({ country }) => country),
      also: settings.also.join('\n'),
      never: settings.never.join('\n'),
    },
  });
  // A field can be gone since it was chosen, such as one of a focus area.
  const chosenFields = fields.map(({ key }) => key).filter((key) => draft.fields.includes(key));
  const chosenLevels = WANTED_LEVELS.filter((level) => draft.levels.includes(level));
  const nameOf = (key: string) => fields.find((field) => field.key === key)?.name ?? key;
  const levelNames = (levels: readonly WantedLevel[]) =>
    listOf(levels.map((level) => WANTED_LEVEL_LABELS[level].toLowerCase()));

  return (
    <FormDialog
      title="What You Look For"
      description="Jobs that do not fit this are left out. What you save here counts for the jobs that were found already and for every next look."
      widthClass="max-w-2xl"
      saveLabel="Save Choices"
      isSaving={isSaving}
      error={error}
      isChanged={isChanged}
      onSave={() =>
        onSave({
          ...settings,
          starts_by_itself: draft.starts_by_itself,
          fields: draft.followsFields ? null : chosenFields,
          levels: draft.followsLevels ? null : chosenLevels,
          places: draft.countries.map(
            (country) =>
              settings.places.find((place) => place.country === country) ?? { country, regions: [] },
          ),
          also: wordsIn(draft.also),
          never: wordsIn(draft.never),
        })
      }
      onClose={() => {
        forget();
        onClose();
      }}
    >
      {isRestored && <RestoredDraftNote />}
      <OwnChoice
        label="Fields of work"
        isFirst
        follows={draft.followsFields}
        followed={
          defaults.fields.length > 0
            ? `Now: ${listOf(defaults.fields.map(nameOf))}.`
            : 'Now: none, because it has no active focus area yet.'
        }
        options={fields.map(({ key, name, from }) => ({
          value: key,
          label: name,
          detail: from === 'focus_area' ? 'one of your focus areas' : undefined,
        }))}
        chosen={chosenFields}
        nothingChosen={
          wordsIn(draft.also).length > 0
            ? undefined
            : 'Choose at least one field of work, or enter a word that always fits.'
        }
        onChange={(change) =>
          edit('follows' in change ? { followsFields: change.follows } : { fields: change.chosen })
        }
      />
      <OwnChoice
        label="Kinds of jobs"
        follows={draft.followsLevels}
        followed={`Now: ${levelNames(defaults.levels)}.`}
        options={WANTED_LEVELS.map((value) => ({ value, label: WANTED_LEVEL_LABELS[value] }))}
        chosen={chosenLevels}
        nothingChosen="Choose at least one kind of job."
        onChange={(change) =>
          edit('follows' in change ? { followsLevels: change.follows } : { levels: change.chosen })
        }
      />
      <CountriesField value={draft.countries} onChange={(countries) => edit({ countries })} />
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <CheckedArea
          label="Words that always fit (optional)"
          value={draft.also}
          max={MAX_WORDS_TEXT}
          rows={4}
          placeholder={'summer analyst\ncompiler'}
          findError={(text) => findWordError(text)}
          onChange={(also) => edit({ also })}
        />
        <CheckedArea
          label="Words that never fit (optional)"
          value={draft.never}
          max={MAX_WORDS_TEXT}
          rows={4}
          placeholder={'sales\nmarketing'}
          findError={(text) => findWordError(text, wordsIn(draft.also))}
          onChange={(never) => edit({ never })}
        />
      </div>
      <p className="cursor-text select-text text-[11px] leading-relaxed text-text-muted">
        Write each word or expression on a line of its own. They are compared with the title of a
        job.
      </p>
      <label className={`items-start ${choiceCardClass(draft.starts_by_itself)}`}>
        <input
          type="checkbox"
          checked={draft.starts_by_itself}
          onChange={(event) => edit({ starts_by_itself: event.target.checked })}
          className="mt-0.5 accent-accent"
        />
        <span className="min-w-0">
          <span className="block font-medium">Look for jobs once a day by itself</span>
          <span className="block text-[11px] leading-relaxed text-text-muted">
            It starts when you open the Job Digest for the first time on a day. Without it, you
            start every look yourself.
          </span>
        </span>
      </label>
    </FormDialog>
  );
}
