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
  type SortDef,
  dayFilters,
  distinctOptions,
} from '../../utils/browse';
import { CHANNEL_LABELS, POSTING_STATUS_LABELS, SOURCE_LABELS, optionsOf } from './applicationMeta';
import { NO_NUMBER_LABEL, canCompare, shownMatch } from './matchMeta';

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
    application.source_detail,
    posting.external_id,
    ...posting.brief.tools,
    currentLabel(application),
    notes,
  ].join(' ');

const MATCH_FILTER_LABELS = {
  strong: 'Strong match or fit',
  good: 'Good match or fit',
  partial: 'Partial match or fit',
  weak: 'Weak match or fit',
  no_number: NO_NUMBER_LABEL,
  unchecked: 'Not checked with AI',
  nothing_to_compare: 'No job description or posting',
} as const;

/** What the filter finds an application by: how well it matches, and whether AI has said so. */
const matchKeys = (application: Application): (keyof typeof MATCH_FILTER_LABELS)[] => {
  const match = shownMatch(application);
  if (match) {
    return [match.level ?? 'no_number'];
  }
  if (!canCompare(application.posting)) {
    return ['nothing_to_compare'];
  }
  return application.first_fit ? ['unchecked', application.first_fit.level] : ['unchecked'];
};

/** More than any number: a match counts more than a fit, because the two are not alike. */
const MATCH_FIRST = 1000;

/** By how much an application matches. One that AI has compared comes before any other. */
const matchValue = ({ match, first_fit: fit }: Application): number | null => {
  const score = shownMatch({ match })?.score ?? null;
  return score === null ? (fit?.score ?? null) : MATCH_FIRST + score;
};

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

/** The order by such a name; an application without one comes last. */
const sortByName = (
  key: string,
  label: string,
  read: (application: Application) => string | null | false | undefined,
): SortDef<Application, null> => ({
  key,
  label,
  value: (application) => read(application) || null,
  defaultDir: 'asc',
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
      key: 'match',
      label: 'Match',
      allLabel: 'All matches',
      options: () => optionsOf(MATCH_FILTER_LABELS),
      matches: (item, value) => matchKeys(item).some((key) => key === value),
    },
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
    // Those without a number come last, whichever way the list is turned.
    { key: 'match', label: 'Match', value: matchValue, defaultDir: 'desc' },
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
    {
      key: 'status',
      label: 'Status',
      value: ({ status }) => STATUS_KEYS.indexOf(keyOf(status)),
      defaultDir: 'desc',
    },
    sortByName('title', 'Job title', ({ posting }) => posting.title),
    sortByName('company', 'Company', ({ posting }) => posting.company),
    sortByName('country', 'Country', ({ posting }) => posting.country),
    sortByName('source', 'Found through', ({ source }) => source && SOURCE_LABELS[source]),
    sortByName('event', 'Event', ({ event_name: event }) => event),
    sortByName('channel', 'How you applied', ({ channel }) => channel && CHANNEL_LABELS[channel]),
    sortByName('posting', 'Job posting', ({ posting }) => POSTING_STATUS_LABELS[posting.status]),
  ],
};
