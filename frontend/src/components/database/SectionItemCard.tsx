import { ChevronDown, ExternalLink, Link2, Pencil } from 'lucide-react';
import { Fragment, useId } from 'react';
import type { ProfileLocale, ProfileSectionName, SkillItem } from '../../api/profileTypes';
import { countOf } from '../../utils/countOf';
import { compactLinkLabel, normalizeDisplayHref } from '../../utils/displayLinks';
import { primaryButtonClass, secondaryButtonClass } from '../ui/dialogButtons';
import { EntryCard } from '../ui/EntryCard';
import { Fact } from '../ui/Fact';
import { Pill } from '../ui/Pill';
import { EntryDetails } from './EntryDetails';
import { type RecordFacts, gapsOf } from './entryGaps';
import { summarizeEntry } from './entrySummary';
import { textsOf } from './entryTexts';
import { FormattedCareerText } from './RichTextEditor';
import { SkillChips } from './SkillChips';

/** Enough to recognize an entry; the details have all of them. */
const SKILLS_SHOWN = 6;

interface SectionItemCardProps {
  section: ProfileSectionName;
  item: Readonly<Record<string, unknown>>;
  /** Language the entry's own text is shown in. */
  locale: ProfileLocale;
  record: RecordFacts;
  skillById: ReadonlyMap<string, SkillItem>;
  isExpanded: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/** One entry of a section: what it is, what it still needs, and on request everything else. */
export function SectionItemCard({
  section,
  item,
  locale,
  record,
  skillById,
  isExpanded,
  onToggle,
  onEdit,
  onDelete,
}: SectionItemCardProps) {
  const titleId = useId();
  const detailsId = useId();
  const summary = summarizeEntry(section, item, locale);
  const texts = textsOf(section, item, locale);
  const gaps = gapsOf(section, item, record);
  const uses = record.usesOfSkill.get(String(item._id)) ?? [];
  const { mark: Mark, facts, states, skillIds, linkUrl } = summary;
  const hasFacts = facts.length > 0 || uses.length > 0 || Boolean(linkUrl);

  return (
    <EntryCard
      titleId={titleId}
      title={summary.title}
      titleLang={summary.titleLang}
      tone={gaps.length > 0 ? 'yours' : 'neutral'}
      mark={typeof Mark === 'string' ? Mark : <Mark className="h-4.5 w-4.5" />}
      facts={
        hasFacts && (
          <>
            {facts.map(({ text, icon, lang }, index) => (
              <Fragment key={index}>
                {icon ? (
                  <Fact icon={icon} lang={lang}>
                    {text}
                  </Fact>
                ) : (
                  <span lang={lang} className="font-medium text-text-secondary">
                    {text}
                  </span>
                )}
              </Fragment>
            ))}
            {uses.length > 0 && (
              <Fact icon={Link2}>{`Used in ${countOf(uses.length, 'entry', 'entries')}`}</Fact>
            )}
            {linkUrl && (
              <a
                href={normalizeDisplayHref(linkUrl)}
                target="_blank"
                rel="noopener noreferrer"
                aria-describedby={titleId}
                className="inline-flex items-start gap-1 underline decoration-border-subtle underline-offset-2 transition-colors hover:text-text-primary hover:decoration-current"
              >
                <ExternalLink aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0" />
                <span className="min-w-0">{compactLinkLabel(linkUrl)}</span>
              </a>
            )}
          </>
        )
      }
      pills={
        (gaps.length > 0 || states.length > 0) && (
          <>
            {gaps.map(({ name, icon }) => (
              <Pill key={name} icon={icon} tone="yours">
                {name}
              </Pill>
            ))}
            {states.map(({ text, icon, lang }) => (
              <Pill key={text} icon={icon} lang={lang}>
                {text}
              </Pill>
            ))}
          </>
        )
      }
      actions={
        <>
          <button
            type="button"
            aria-label={`Edit ${summary.title}`}
            onClick={onEdit}
            className={primaryButtonClass}
          >
            <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
            Edit
          </button>
          <button
            type="button"
            aria-expanded={isExpanded}
            aria-controls={isExpanded ? detailsId : undefined}
            aria-describedby={titleId}
            onClick={onToggle}
            className={secondaryButtonClass}
          >
            Details
            <ChevronDown
              aria-hidden="true"
              className={`h-3.5 w-3.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
            />
          </button>
        </>
      }
    >
      {isExpanded ? (
        <EntryDetails
          id={detailsId}
          titleId={titleId}
          summary={summary}
          texts={texts}
          gaps={gaps}
          uses={uses}
          locale={locale}
          skillById={skillById}
          onDelete={onDelete}
        />
      ) : (
        (texts.length > 0 || skillIds.length > 0) && (
          <div className="mt-2.5 space-y-2 @sm:pl-13">
            {texts.length > 0 && (
              <p
                lang={texts[0].lang}
                className="line-clamp-2 cursor-text select-text text-xs leading-relaxed wrap-anywhere text-text-secondary"
              >
                <FormattedCareerText text={texts[0].lines.join(' ')} />
              </p>
            )}
            {skillIds.length > 0 && (
              <SkillChips
                ids={skillIds}
                skillById={skillById}
                locale={locale}
                limit={SKILLS_SHOWN}
              />
            )}
          </div>
        )
      )}
    </EntryCard>
  );
}
