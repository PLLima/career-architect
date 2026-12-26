import type { FoundThrough, PostingSource } from '../../api/applicationTypes';
import { checkOptional } from '../../utils/contactChecks';
import { CheckedField } from '../ui/CheckedField';
import { ListField } from '../ui/ListField';
import { MAX_NAME_CHARS, SOURCE_LABELS, optionsOf } from './applicationMeta';

const checkEvent = checkOptional(MAX_NAME_CHARS);

/** How somebody heard of the position, and the event when it was one. */
export function FoundThroughFields({
  value: { source, event_name: eventName },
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
          check={checkEvent}
          onChange={(name) => onChange({ event_name: name })}
        />
      )}
    </>
  );
}
