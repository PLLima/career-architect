import { Search } from 'lucide-react';
import { useId, useState } from 'react';
import type { DigestField } from '../../api/digestTypes';
import { matchesSearch } from '../../utils/browse';
import { countOf } from '../../utils/countOf';
import { FIELD_INPUT_CLASS } from '../ui/CheckedField';
import { Chapter } from './Chapter';
import { Checkboxes } from './Checkboxes';
import { someOf } from './digestMeta';

/** From here on, somebody rather types the name of a field than looks for it. */
const MANY_FIELDS = 12;
/** The focus areas that are no field of the app's list. */
const OWN_CHAPTER = 'Your focus areas';

/** The fields by their chapters, those of the person first. */
function chaptersOf(fields: readonly DigestField[]): [string, DigestField[]][] {
  const chapters = new Map<string, DigestField[]>();
  for (const field of [
    ...fields.filter(({ chapter }) => !chapter),
    ...fields.filter(({ chapter }) => chapter),
  ]) {
    const name = field.chapter || OWN_CHAPTER;
    chapters.set(name, [...(chapters.get(name) ?? []), field]);
  }
  return [...chapters];
}

interface FieldChaptersProps {
  fields: readonly DigestField[];
  chosen: readonly string[];
  onChange: (chosen: string[]) => void;
}

/** Every field of work, in chapters that open and close, with a search. */
export function FieldChapters({ fields, chosen, onChange }: FieldChaptersProps) {
  const searchId = useId();
  const [query, setQuery] = useState('');
  const isSearching = query.trim() !== '';
  const chapters = chaptersOf(fields);
  const isChosen = ({ key }: DigestField) => chosen.includes(key);
  // What is chosen already is in sight from the start.
  const [open, setOpen] = useState<readonly string[]>(() =>
    chapters.filter(([, all]) => all.some(isChosen)).map(([name]) => name),
  );
  const found = chapters
    .map(([name, all]) => ({
      name,
      all,
      shown: isSearching
        ? all.filter((field) => matchesSearch(`${field.name} ${name}`, query))
        : all,
    }))
    .filter(({ shown }) => shown.length > 0);

  return (
    <div className="space-y-2">
      {fields.length > MANY_FIELDS && (
        <div className="relative sm:max-w-72">
          <label htmlFor={searchId} className="sr-only">
            Search fields of work
          </label>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
          />
          <input
            id={searchId}
            type="search"
            autoComplete="off"
            value={query}
            placeholder="Search fields of work"
            onChange={(event) => setQuery(event.target.value)}
            // Enter would save the form.
            onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
            className={`${FIELD_INPUT_CLASS} pl-8`}
          />
        </div>
      )}
      <ul className="grid items-start gap-2 sm:grid-cols-2">
        {found.map(({ name, all, shown }) => {
          const names = all.filter(isChosen).map((field) => field.name);
          return (
            <Chapter
              key={name}
              name={name}
              detail={names.length > 0 ? someOf(names) : countOf(all.length, 'field')}
              isMarked={names.length > 0}
              headingLevel="h4"
              isOpen={isSearching || open.includes(name)}
              onToggle={() =>
                setOpen(
                  open.includes(name) ? open.filter((other) => other !== name) : [...open, name],
                )
              }
              className="overflow-hidden rounded-lg border border-border-subtle"
            >
              <div className="grid gap-1.5 px-3.5 py-2.5">
                <Checkboxes
                  options={shown.map((field) => ({
                    value: field.key,
                    label: field.name,
                    detail:
                      field.chapter && field.from === 'focus_area'
                        ? 'one of your focus areas'
                        : undefined,
                  }))}
                  chosen={chosen}
                  onChange={onChange}
                />
              </div>
            </Chapter>
          );
        })}
      </ul>
      <p role="status" className="cursor-text select-text text-xs text-text-muted empty:hidden">
        {isSearching &&
          found.length === 0 &&
          'No field has this name. You can add it to the words that always fit instead.'}
      </p>
    </div>
  );
}
