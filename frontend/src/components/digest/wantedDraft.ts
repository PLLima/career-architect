import type {
  ContractKind,
  Digest,
  DigestSettings,
  PayPeriod,
  WantedPlace,
  WorkingHours,
  Workplace,
} from '../../api/digestTypes';
import {
  AGES,
  readDuration,
  readExperience,
  readPay,
  readStarts,
} from '../../utils/wantedNumbers';
import { addWords } from '../../utils/wantedWords';
import { CONTRACT_LABELS, HOURS_LABELS, WANTED_LEVELS, WORKPLACE_LABELS } from './digestMeta';

/** A list of words, and what was typed after them and is no part of it yet. */
export interface WordList {
  words: string[];
  typed: string;
}

/** The form of what a person looks for, as it is on the screen. */
export interface WantedDraft {
  followsFields: boolean;
  fields: string[];
  followsLevels: boolean;
  levels: string[];
  places: WantedPlace[];
  workplaces: string[];
  /** "" is any time. */
  postedWithin: string;
  alwaysFit: WordList;
  neverFit: WordList;
  notAt: WordList;
  contracts: string[];
  hours: string[];
  pay: { amount: string; currency: string; per: PayPeriod | '' };
  starts: { first: string; last: string };
  lasts: { least: string; most: string };
  experience: string;
  onlyMyLanguages: boolean;
  needsPermit: boolean;
}

const listOfWords = (words: string[]): WordList => ({ words, typed: '' });
const textOf = (value: number | undefined | null): string => String(value ?? '');

export const draftOf = ({ settings, defaults }: Digest): WantedDraft => ({
  followsFields: settings.fields === null,
  // An own choice starts with what counted until now.
  fields: settings.fields ?? defaults.fields,
  followsLevels: settings.levels === null,
  levels: settings.levels ?? defaults.levels,
  places: settings.places,
  workplaces: settings.workplaces,
  postedWithin: textOf(settings.posted_within),
  alwaysFit: listOfWords(settings.also),
  neverFit: listOfWords(settings.never),
  notAt: listOfWords(settings.not_at),
  contracts: settings.contracts,
  hours: settings.hours,
  pay: {
    amount: textOf(settings.pay?.amount),
    currency: settings.pay?.currency ?? '',
    per: settings.pay?.per ?? '',
  },
  starts: settings.starts ?? { first: '', last: '' },
  lasts: { least: textOf(settings.lasts?.least), most: textOf(settings.lasts?.most) },
  experience: textOf(settings.experience),
  onlyMyLanguages: settings.only_my_languages,
  needsPermit: settings.needs_permit,
});

const isTexts = (values: readonly unknown[]): boolean =>
  values.every((value) => typeof value === 'string');

/** Whether the form can show what was kept of it. */
export const isWantedDraft = (draft: WantedDraft): boolean =>
  [draft.alwaysFit, draft.neverFit, draft.notAt].every(({ words }) => isTexts(words)) &&
  draft.places.every(
    ({ country, regions }) =>
      typeof country === 'string' && Array.isArray(regions) && isTexts(regions),
  );

/** The chosen ones of a list, in its order; one that is no longer there is left out. */
export const chosenOf = <T extends string>(all: readonly T[], chosen: readonly string[]): T[] =>
  all.filter((value) => chosen.includes(value));

/** What a right form says. */
export function settingsOf(draft: WantedDraft, { fields }: Pick<Digest, 'fields'>): DigestSettings {
  // A word that was typed and not added yet counts, too.
  const wordsOf = ({ words, typed }: WordList) => addWords(typed, words).words;
  return {
    fields: draft.followsFields
      ? null
      : chosenOf(
          fields.map(({ key }) => key),
          draft.fields,
        ),
    levels: draft.followsLevels ? null : chosenOf(WANTED_LEVELS, draft.levels),
    places: draft.places,
    workplaces: chosenOf(Object.keys(WORKPLACE_LABELS) as Workplace[], draft.workplaces),
    posted_within: AGES.find((days) => String(days) === draft.postedWithin) ?? null,
    also: wordsOf(draft.alwaysFit),
    never: wordsOf(draft.neverFit),
    not_at: wordsOf(draft.notAt),
    contracts: chosenOf(Object.keys(CONTRACT_LABELS) as ContractKind[], draft.contracts),
    hours: chosenOf(Object.keys(HOURS_LABELS) as WorkingHours[], draft.hours),
    pay: readPay(draft.pay.amount, draft.pay.currency, draft.pay.per),
    starts: readStarts(draft.starts.first, draft.starts.last),
    lasts: readDuration(draft.lasts.least, draft.lasts.most),
    experience: readExperience(draft.experience),
    only_my_languages: draft.onlyMyLanguages,
    needs_permit: draft.needsPermit,
  };
}
