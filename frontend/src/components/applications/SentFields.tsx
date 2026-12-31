import type { Channel, SentDocument } from '../../api/applicationTypes';
import { optionsOf } from '../../utils/browse';
import { choiceCardClass } from '../ui/choiceCard';
import { FIELD_LABEL_CLASS } from '../ui/CheckedField';
import { ListField } from '../ui/ListField';
import {
  CHANNEL_LABELS,
  DOCUMENT_NAMES,
  type WrittenDocuments,
  documentsOf,
} from './applicationMeta';

export function SentDocumentsField({
  application,
  value,
  onChange,
}: {
  application: WrittenDocuments;
  value: SentDocument[];
  onChange: (value: SentDocument[]) => void;
}) {
  const documents = documentsOf(application);
  return documents.length === 0 ? null : (
    <fieldset className="min-w-0 space-y-1.5">
      <legend className={`${FIELD_LABEL_CLASS} mb-1`}>What did you send?</legend>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {documents.map((name) => (
          <label key={name} className={choiceCardClass(value.includes(name))}>
            <input
              type="checkbox"
              checked={value.includes(name)}
              onChange={(event) =>
                onChange(
                  event.target.checked ? [...value, name] : value.filter((sent) => sent !== name),
                )
              }
              className="shrink-0 accent-accent"
            />
            {DOCUMENT_NAMES[name]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function ChannelField({
  value,
  onChange,
}: {
  value: Channel | null;
  onChange: (value: Channel | null) => void;
}) {
  return (
    <ListField<Channel | ''>
      label="How did you apply?"
      value={value ?? ''}
      onChange={(channel) => onChange(channel || null)}
      options={[{ value: '', label: 'Not specified' }, ...optionsOf(CHANNEL_LABELS)]}
    />
  );
}
