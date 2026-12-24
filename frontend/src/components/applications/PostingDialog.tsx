import { useId } from 'react';
import type {
  Application,
  PostingInput,
  PostingSource,
  PostingStatus,
} from '../../api/applicationTypes';
import { useKeptDraft } from '../../hooks/useKeptDraft';
import { checkOptional, checkRequired } from '../../utils/contactChecks';
import { countryName, findCountry } from '../../utils/countries';
import { CheckedArea, CheckedField, FIELD_LABEL_CLASS } from '../ui/CheckedField';
import { ChosenField } from '../ui/ChosenField';
import { CountrySelect } from '../ui/CountrySelect';
import { FormDialog } from '../ui/FormDialog';
import { SelectMenu } from '../ui/SelectMenu';
import {
  APPLICATION_DRAFT_KEY,
  POSTING_STATUS_LABELS,
  SOURCE_LABELS,
  optionsOf,
} from './applicationMeta';
import { RestoredDraftNote } from './RestoredDraftNote';

const MAX_NAME_CHARS = 200;
const MAX_REFERENCE_CHARS = 100;
const MAX_DESCRIPTION_CHARS = 200_000;

const checkCompany = checkRequired('the company', MAX_NAME_CHARS);
const checkTitle = checkRequired('the job title', MAX_NAME_CHARS);
const checkEvent = checkOptional(MAX_NAME_CHARS);
const checkReference = checkOptional(MAX_REFERENCE_CHARS);

interface PostingDialogProps {
  application: Application;
  isSaving: boolean;
  error: string | null;
  onSave: (posting: PostingInput) => void;
  onClose: () => void;
}

/** Corrects what is known about the job. */
export function PostingDialog({
  application,
  isSaving,
  error,
  onSave,
  onClose,
}: PostingDialogProps) {
  const { company, title, description, source, status } = application.posting;
  const { draft, edit, isChanged, isRestored, forget } = useKeptDraft<PostingInput>(
    APPLICATION_DRAFT_KEY,
    'posting',
    application.id,
    {
      company,
      title,
      country: application.posting.country,
      description,
      source,
      event_name: application.posting.event_name,
      external_id: application.posting.external_id,
      status,
    },
  );
  const baseId = useId();
  const country = draft.country.trim();

  return (
    <FormDialog
      title="Edit Job Posting"
      description="Postings are taken down, so the text is kept here."
      saveLabel="Save Job Posting"
      isSaving={isSaving}
      error={error}
      isChanged={isChanged}
      onSave={() => onSave(draft)}
      onClose={() => {
        forget();
        onClose();
      }}
    >
      {isRestored && <RestoredDraftNote />}
      <div className="grid gap-4 sm:grid-cols-2">
        <CheckedField
          label="Job title"
          value={draft.title}
          check={checkTitle}
          required
          onChange={(title) => edit({ title })}
        />
        <CheckedField
          label="Company"
          value={draft.company}
          check={checkCompany}
          required
          onChange={(company) => edit({ company })}
        />
        <ChosenField
          label="Country"
          value={country}
          error={findCountry(country) ? undefined : 'Choose a country from the list.'}
        >
          {(list) => (
            <CountrySelect
              {...list}
              label="Country"
              value={country}
              onChange={(code) => edit({ country: countryName(code) })}
            />
          )}
        </ChosenField>
        <CheckedField
          label="Employer's reference (optional)"
          value={draft.external_id}
          check={checkReference}
          placeholder="R12345"
          onChange={(reference) => edit({ external_id: reference })}
        />
        <div className="space-y-1">
          <label htmlFor={`${baseId}-source`} className={FIELD_LABEL_CLASS}>
            Found through
          </label>
          <SelectMenu<PostingSource | ''>
            id={`${baseId}-source`}
            value={draft.source ?? ''}
            onChange={(source) => edit({ source: source || null })}
            options={[{ value: '', label: 'Not specified' }, ...optionsOf(SOURCE_LABELS)]}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${baseId}-status`} className={FIELD_LABEL_CLASS}>
            The posting is
          </label>
          <SelectMenu<PostingStatus>
            id={`${baseId}-status`}
            value={draft.status}
            onChange={(status) => edit({ status })}
            options={optionsOf(POSTING_STATUS_LABELS)}
          />
        </div>
        {draft.source === 'event' && (
          <CheckedField
            label="Event (optional)"
            value={draft.event_name}
            check={checkEvent}
            onChange={(name) => edit({ event_name: name })}
          />
        )}
      </div>
      <CheckedArea
        label="Description (optional)"
        value={draft.description}
        max={MAX_DESCRIPTION_CHARS}
        rows={12}
        onChange={(description) => edit({ description })}
      />
    </FormDialog>
  );
}
