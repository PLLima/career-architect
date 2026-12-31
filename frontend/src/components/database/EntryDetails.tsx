import { AlignLeft, Globe, Link2, List, PencilLine, Trash2, Wrench } from 'lucide-react';
import type { ProfileLocale, SkillItem } from '../../api/profileTypes';
import { DetailsPart } from '../applications/DetailsPart';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { DATABASE_NAV_ICONS } from './databaseNavIcons';
import type { EntryGap, SkillUse } from './entryGaps';
import type { EntrySummary } from './entrySummary';
import type { EntryText } from './entryTexts';
import { FormattedCareerText } from './RichTextEditor';
import { localizedIn } from './sectionMeta';
import { SkillChips } from './SkillChips';

const TEXT_CLASS =
  'cursor-text select-text text-xs leading-relaxed wrap-anywhere text-text-secondary';

interface EntryDetailsProps {
  id: string;
  titleId: string;
  summary: EntrySummary;
  texts: readonly EntryText[];
  gaps: readonly EntryGap[];
  /** For a skill: the entries linked to it. */
  uses: readonly SkillUse[];
  locale: ProfileLocale;
  skillById: ReadonlyMap<string, SkillItem>;
  onDelete: () => void;
}

/** One entry that uses a skill, by its name and the employer. */
function Use({ use, locale }: { use: SkillUse; locale: ProfileLocale }) {
  const Icon = DATABASE_NAV_ICONS[use.section];
  const isExperience = use.section === 'experiences';
  const name = localizedIn(isExperience ? use.item.title : use.item.name, locale);
  const company = isExperience ? localizedIn(use.item.company, locale) : null;
  return (
    <li className={`flex items-start gap-1.5 ${TEXT_CLASS}`}>
      <Icon aria-hidden="true" className="mt-1 h-3 w-3 shrink-0 text-text-muted" />
      <span>
        <span lang={name.lang}>{name.text}</span>
        {company?.text && (
          <span lang={company.lang} className="text-text-muted">
            , {company.text}
          </span>
        )}
      </span>
    </li>
  );
}

/** What the card of an entry shows on request: all of its texts, its settings and its deletion. */
export function EntryDetails({
  id,
  titleId,
  summary,
  texts,
  gaps,
  uses,
  locale,
  skillById,
  onDelete,
}: EntryDetailsProps) {
  return (
    <div id={id} className="mt-3.5 space-y-4 border-t border-border-subtle pt-3.5">
      {gaps.length > 0 && (
        <DetailsPart title="Still to complete" icon={PencilLine}>
          {gaps.map(({ name, advice }) => (
            <p key={name} className={TEXT_CLASS}>
              {name}. {advice}
            </p>
          ))}
        </DetailsPart>
      )}

      {texts.map(({ label, lines, lang }) => (
        <DetailsPart key={label} title={label} icon={lines.length > 1 ? List : AlignLeft}>
          {lines.length > 1 ? (
            <ul lang={lang} className={`list-disc space-y-1 pl-4 ${TEXT_CLASS}`}>
              {lines.map((line, index) => (
                <li key={index}>
                  <FormattedCareerText text={line} />
                </li>
              ))}
            </ul>
          ) : (
            <p lang={lang} className={TEXT_CLASS}>
              <FormattedCareerText text={lines[0]} />
            </p>
          )}
        </DetailsPart>
      ))}

      {summary.skillIds.length > 0 && (
        <DetailsPart title="Linked skills" icon={Wrench}>
          <SkillChips ids={summary.skillIds} skillById={skillById} locale={locale} />
        </DetailsPart>
      )}

      {uses.length > 0 && (
        <DetailsPart title="Used in" icon={Link2}>
          <ul className="grid gap-x-4 gap-y-1 @2xl:grid-cols-2">
            {uses.map((use) => (
              <Use key={use.item._id} use={use} locale={locale} />
            ))}
          </ul>
        </DetailsPart>
      )}

      <DetailsPart title="Website settings" icon={Globe}>
        <dl className="grid gap-x-4 gap-y-2 text-xs @sm:grid-cols-2 @3xl:grid-cols-3">
          {summary.websiteSettings.map(({ label, value, lang, note }) => (
            <div key={label} className="min-w-0">
              <dt className="cursor-text select-text text-[11px] text-text-muted">{label}</dt>
              <dd className="cursor-text select-text wrap-anywhere text-text-primary">
                <span lang={lang}>{value}</span>
                {note && <span className="text-text-muted">. {note}</span>}
              </dd>
            </div>
          ))}
        </dl>
      </DetailsPart>

      <div className="flex flex-wrap gap-2 border-t border-border-subtle pt-3.5">
        <button
          type="button"
          aria-describedby={titleId}
          onClick={onDelete}
          className={`${secondaryButtonClass} enabled:hover:border-red-500/40! enabled:hover:text-danger!`}
        >
          <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
          Delete
        </button>
      </div>
    </div>
  );
}
