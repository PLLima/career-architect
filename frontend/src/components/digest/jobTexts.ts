/** What a found job says about its terms, in the words of the cards and the filters. */
import type { FoundJob, HiddenReason, OpenPoint, PayPeriod } from '../../api/digestTypes';
import { countOf } from '../../utils/countOf';
import { today } from '../../utils/days';
import { MONTH_NAMES } from '../../utils/entryChecks';
import { namesBehind } from '../../utils/jobNames';
import { listOf } from '../../utils/listOf';
import { longDay } from '../../utils/localTime';
import {
  CONTRACT_LABELS,
  HOURS_LABELS,
  LEVEL_LABELS,
  PAY_PERIOD_LABELS,
  WORKPLACE_LABELS,
  dayOfJob,
} from './digestMeta';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Later, nobody counts the days any more. */
const COUNTED_DAYS = 30;

/** How many days ago a day was; negative for one that is still to come. */
export const daysSince = (day: string, now: string = today()): number =>
  Math.round((Date.parse(now) - Date.parse(day)) / DAY_MS);

/** "Posted today", "Found 3 days ago" or "Posted on September 1, 2026". */
export function postedText(job: FoundJob): string {
  const day = dayOfJob(job);
  const days = daysSince(day);
  const when =
    days === 0
      ? 'today'
      : days === 1
        ? 'yesterday'
        : days > 1 && days <= COUNTED_DAYS
          ? `${countOf(days, 'day')} ago`
          : `on ${longDay(`${day}T00:00`)}`;
  return `${job.posted_at ? 'Posted' : 'Found'} ${when}`;
}

/** "€1,200–€1,500 a month". */
export function payText({ pay }: FoundJob): string {
  if (!pay) {
    return '';
  }
  const { format } = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: pay.currency,
    maximumFractionDigits: 0,
  });
  const amounts = [...new Set([pay.least, pay.most])].map((amount) => format(amount));
  return `${amounts.join('–')} ${PAY_PERIOD_LABELS[pay.per]}`;
}

/** As the service compares pay that is given for different periods. */
const IN_A_YEAR: Record<PayPeriod, number> = {
  hour: 1_820,
  day: 220,
  week: 52,
  month: 12,
  year: 1,
};
/** The pay as a list sorts it: amounts are only compared within one currency. */
export const payOrder = ({ pay }: FoundJob): string | null =>
  pay && `${pay.currency} ${Math.round(pay.most * IN_A_YEAR[pay.per])}`;

/** "Right away" or "March 2027". */
export function startText(starts: string): string {
  const [year, month] = starts.split('-');
  return starts === 'now' ? 'Right away' : month ? `${MONTH_NAMES[Number(month) - 1]} ${year}` : '';
}

export function lengthText({ lasts }: FoundJob): string {
  if (!lasts) {
    return '';
  }
  const { least, most } = lasts;
  return least === most ? countOf(most, 'month') : `${least} to ${countOf(most, 'month')}`;
}

export function experienceText({ experience }: FoundJob): string {
  return experience === null
    ? ''
    : experience === 0
      ? 'None needed'
      : `At least ${countOf(experience, 'year')}`;
}

/** Everything that is known about a job, for its details. */
export function termsOf(job: FoundJob): { label: string; text: string }[] {
  const { works, workplace, contracts, contract, hours, starts, fields, sources } = job;
  return [
    ...namesBehind(job),
    { label: 'Kind of job', text: LEVEL_LABELS[job.level] },
    { label: 'Field', text: fields.join(', ') },
    { label: 'Workplace', text: works ? WORKPLACE_LABELS[works] : workplace },
    {
      label: 'Contract',
      text: contracts.length > 0 ? contracts.map((one) => CONTRACT_LABELS[one]).join(', ') : contract,
    },
    { label: 'Working hours', text: hours.map((one) => HOURS_LABELS[one]).join(', ') },
    { label: 'Pay', text: payText(job) },
    { label: 'Start', text: startText(starts) },
    { label: 'Length', text: lengthText(job) },
    { label: 'Experience', text: experienceText(job) },
    { label: job.posted_at ? 'Posted' : 'First seen', text: longDay(`${dayOfJob(job)}T00:00`) },
    { label: 'Found at', text: listOf(sources) },
  ].filter(({ text }) => text);
}

/** What can hide a job, as a list names it. */
export const REASON_LABELS: Record<HiddenReason, string> = {
  region: 'Region',
  workplace: 'Workplace',
  age: 'How recent',
  contract: 'Contract',
  hours: 'Working hours',
  pay: 'Pay',
  start: 'Start',
  duration: 'Length',
  experience: 'Experience',
  language: 'Languages',
  permit: 'Citizens or visa',
};

const OPEN_LABELS: Record<Exclude<OpenPoint, 'currency' | 'remote_from'>, string> = {
  country: 'the country',
  region: 'the region',
  workplace: 'the workplace',
  age: 'the day it was posted',
  contract: 'the contract',
  hours: 'the working hours',
  pay: 'the pay',
  start: 'the start',
  duration: 'the length',
  experience: 'the experience it asks for',
};

/** What the person asked for and a job leaves open, in sentences. */
export function openNotes({ open }: FoundJob): string[] {
  const missing = (Object.keys(OPEN_LABELS) as (keyof typeof OPEN_LABELS)[]).filter((point) =>
    open.includes(point),
  );
  return [
    ...(missing.length > 0
      ? [`Not stated: ${listOf(missing.map((point) => OPEN_LABELS[point]))}.`]
      : []),
    ...(open.includes('currency') ? ['Its pay is in another currency than yours.'] : []),
    ...(open.includes('remote_from')
      ? ['It is remote, but does not say from which countries.']
      : []),
  ];
}
