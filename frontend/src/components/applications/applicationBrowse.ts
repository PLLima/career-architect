import type { Application } from '../../api/applicationTypes';
import {
  SITUATION_LABELS,
  type Situation,
  STAGES,
  STAGE_LABELS,
  STATUS_KEYS,
  currentLabel,
  keyOf,
  situationOf,
} from '../../utils/applicationStatus';
import {
  type BrowseConfig,
  type FilterDef,
  dayFilters,
  distinctOptions,
} from '../../utils/browse';
import { CHANNEL_LABELS, POSTING_STATUS_LABELS, SOURCE_LABELS, optionsOf } from './applicationMeta';

/** The filter that `SituationFilter` shows, instead of a list. */
export const SITUATION_FILTER = 'situation';
const SITUATIONS = Object.keys(SITUATION_LABELS) as Situation[];

/** The text a search looks in. */
export const applicationText = ({ posting, notes, ...application }: Application): string =>
  [
    posting.title,
    posting.company,
    posting.country,
    application.event_name,
    posting.external_id,
    ...posting.brief.tools,
    currentLabel(application),
    notes,
  ].join(' ');

/** A filter by one of the names an application has. */
const byName = (
  key: string,
  label: string,
  allLabel: string,
  read: (application: Application) => string,
): FilterDef<Application, null> => ({
  key,
  label,
  allLabel,
  options: (items) => distinctOptions(items, (item) => [{ value: read(item), label: read(item) }]),
  matches: (item, value) => read(item) === value,
});

export const APPLICATION_BROWSE: BrowseConfig<Application, null> = {
  filters: [
    {
      key: SITUATION_FILTER,
      label: 'Situation',
      allLabel: 'All situations',
      options: () => optionsOf(SITUATION_LABELS),
      matches: ({ status }, value) => situationOf(status) === value,
      scope: true,
    },
    {
      key: 'status',
      label: 'Status',
      allLabel: 'All statuses',
      // By name, because some statuses have another one when the documents did not come first.
      options: (items) =>
        STATUS_KEYS.flatMap((key) =>
          distinctOptions(
            items.filter(({ status }) => keyOf(status) === key),
            (item) => [{ value: currentLabel(item), label: currentLabel(item) }],
          ),
        ),
      matches: (item, value) => currentLabel(item) === value,
    },
    byName('company', 'Company', 'All companies', ({ posting }) => posting.company),
    byName('country', 'Country', 'All countries', ({ posting }) => posting.country),
    {
      key: 'source',
      label: 'Found through',
      allLabel: 'All sources',
      options: () => optionsOf(SOURCE_LABELS),
      matches: ({ source }, value) => source === value,
    },
    byName('event', 'Event', 'All events', ({ event_name: event }) => event),
    {
      key: 'stage',
      label: 'Stage reached',
      allLabel: 'All stages',
      options: () => optionsOf(STAGE_LABELS),
      matches: ({ status }, value) => status.stage === value,
    },
    {
      key: 'channel',
      label: 'How you applied',
      allLabel: 'All ways',
      options: () => optionsOf(CHANNEL_LABELS),
      matches: ({ channel }, value) => channel === value,
    },
    {
      key: 'posting',
      label: 'Job posting',
      allLabel: 'All postings',
      options: () => optionsOf(POSTING_STATUS_LABELS),
      matches: ({ posting }, value) => posting.status === value,
    },
    ...dayFilters<Application, null>(
      { from: 'Applied from', until: 'Applied until' },
      ({ applied_at: day }) => day,
    ),
  ],
  sorts: [
    {
      key: 'turn',
      label: 'Whose turn it is',
      value: ({ status }) => SITUATIONS.indexOf(situationOf(status)),
      defaultDir: 'asc',
    },
    {
      key: 'updated',
      label: 'Last change',
      value: ({ updated_at: updated }) => updated || null,
      defaultDir: 'desc',
    },
    {
      key: 'step',
      label: 'Day of the last step',
      value: ({ status }) => status.date || null,
      defaultDir: 'desc',
    },
    {
      key: 'applied',
      label: 'Day you applied',
      value: ({ applied_at: applied }) => applied || null,
      defaultDir: 'desc',
    },
    {
      key: 'added',
      label: 'Day added',
      value: ({ created_at: created }) => created || null,
      defaultDir: 'desc',
    },
    {
      key: 'stage',
      label: 'Stage reached',
      value: ({ status }) => STAGES.indexOf(status.stage),
      defaultDir: 'desc',
    },
    { key: 'title', label: 'Job title', value: ({ posting }) => posting.title, defaultDir: 'asc' },
    {
      key: 'company',
      label: 'Company',
      value: ({ posting }) => posting.company,
      defaultDir: 'asc',
    },
    {
      key: 'country',
      label: 'Country',
      value: ({ posting }) => posting.country || null,
      defaultDir: 'asc',
    },
  ],
};
