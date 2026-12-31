import { Users } from 'lucide-react';
import type { ProfileLocale, SkillItem } from '../../api/profileTypes';
import { isSoftSkillCategory } from '../../utils/careerRichText';
import { localizedIn } from './sectionMeta';

interface SkillChipsProps {
  ids: readonly string[];
  skillById: ReadonlyMap<string, SkillItem>;
  locale: ProfileLocale;
  /** How many to show before the others are only counted. */
  limit?: number;
}

/** The skills linked to an entry. They all look alike; a soft one has an icon. */
export function SkillChips({ ids, skillById, locale, limit = ids.length }: SkillChipsProps) {
  const chipClass =
    'inline-flex cursor-text select-text items-center gap-1 rounded-md border border-border-subtle bg-surface-elevated px-1.5 py-0.5 text-[11px] text-text-secondary';
  const more = ids.length - limit;
  return (
    <ul className="flex flex-wrap items-center gap-1.5">
      {ids.slice(0, limit).map((id) => {
        const skill = skillById.get(id);
        const { text, lang } = localizedIn(skill?.name, locale);
        return (
          <li key={id} lang={text ? lang : undefined} className={chipClass}>
            {isSoftSkillCategory(skill?.category) && (
              <Users aria-hidden="true" className="h-3 w-3 shrink-0" />
            )}
            {text || id}
          </li>
        );
      })}
      {more > 0 && (
        <li className="cursor-text select-text text-[11px] text-text-muted">
          +{more} more<span className="sr-only"> in the details</span>
        </li>
      )}
    </ul>
  );
}
