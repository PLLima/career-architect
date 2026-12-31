import type { FoundThrough, PostingSource } from '../../api/applicationTypes';
import { optionsOf } from '../../utils/browse';
import { checkOptional } from '../../utils/contactChecks';
import { CheckedField } from '../ui/CheckedField';
import { ListField } from '../ui/ListField';
import { MAX_NAME_CHARS, SOURCE_LABELS } from './applicationMeta';

const checkName = checkOptional(MAX_NAME_CHARS);

/** How somebody heard of the position: also which event, or what it was if nothing else fits. */
export function FoundThroughFields({
  value: { source, event_name: eventName, source_detail: detail },
  onChange,
}: {
  value: FoundThrough;
  onChange: (change: Partial<FoundThrough>) => void;
}) {
  return (
    <>
      <ListField<PostingSource | ''>
        label="Found through"
        value={source ?? ''}
        onChange={(next) => onChange({ source: next || null })}
        options={[{ value: '', label: 'Not specified' }, ...optionsOf(SOURCE_LABELS)]}
      />
      {source === 'event' && (
        <CheckedField
          label="Event (optional)"
          value={eventName}
          check={checkName}
          onChange={(name) => onChange({ event_name: name })}
        />
      )}
      {source === 'other' && (
        <CheckedField
          label="What it was (optional)"
          value={detail}
          check={checkName}
          onChange={(what) => onChange({ source_detail: what })}
        />
      )}
    </>
  );
}
