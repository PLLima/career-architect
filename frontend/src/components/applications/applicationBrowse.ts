import type { Application } from '../../api/applicationTypes';
import {
  SITUATION_LABELS,
  type Situation,
  STAGES,
  STAGE_LABELS,
  situationOf,
  statusLabel,
} from '../../utils/applicationStatus';
import { type BrowseConfig, distinctOptions } from '../../utils/browse';
import { SOURCE_LABELS, optionsOf } from './applicationMeta';

/** The text a search looks in. */
export const applicationText = ({ posting, notes, ...application }: Application): string =>
  [
    posting.title,
    posting.company,
    posting.country,
    posting.event_name,
    posting.external_id,
    statusLabel(application.status),
    notes,
  ].join(' ');

export const APPLICATION_BROWSE: BrowseConfig<Application, null> = {
  filters: [
    {
      key: 'situation',
      label: 'Situation',
      allLabel: 'All situations',
      options: () => optionsOf<Situation>(SITUATION_LABELS),
      matches: ({ status }, value) => situationOf(status) === value,
    },
    {
      key: 'stage',
      label: 'Stage reached',
      allLabel: 'All stages',
      options: () => optionsOf(STAGE_LABELS),
      matches: ({ status }, value) => status.stage === value,
    },
    {
      key: 'company',
      label: 'Company',
      allLabel: 'All companies',
      options: (items) =>
        distinctOptions(items, ({ posting: { company } }) => [{ value: company, label: company }]),
      matches: ({ posting }, value) => posting.company === value,
    },
    {
      key: 'country',
      label: 'Country',
      allLabel: 'All countries',
      options: (items) =>
        distinctOptions(items, ({ posting: { country } }) => [{ value: country, label: country }]),
      matches: ({ posting }, value) => posting.country === value,
    },
    {
      key: 'source',
      label: 'Found through',
      allLabel: 'All sources',
      options: () => optionsOf(SOURCE_LABELS),
      matches: ({ posting }, value) => posting.source === value,
    },
  ],
  sorts: [
    {
      key: 'updated',
      label: 'Last change',
      value: ({ updated_at: updated }) => updated || null,
      defaultDir: 'desc',
    },
    {
      key: 'applied',
      label: 'Day you applied',
      value: ({ applied_at: applied }) => applied || null,
      defaultDir: 'desc',
    },
    {
      key: 'stage',
      label: 'Stage reached',
      value: ({ status }) => STAGES.indexOf(status.stage),
      defaultDir: 'desc',
    },
    {
      key: 'company',
      label: 'Company',
      value: ({ posting }) => posting.company,
      defaultDir: 'asc',
    },
    { key: 'title', label: 'Job title', value: ({ posting }) => posting.title, defaultDir: 'asc' },
  ],
};
