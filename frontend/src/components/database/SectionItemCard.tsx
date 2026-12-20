import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Globe,
  Pencil,
  Trash2,
} from 'lucide-react';
import type { SkillItem } from '../../api/profileTypes';
import {
  getSkillBadgeClasses,
  isSoftSkillCategory,
} from '../../utils/careerRichText';
import { openViaTauriIfAvailable } from '../../utils/pdfLinks';
import { FocusAreaIconDisplay } from './LucideIconPicker';
import { FormattedCareerText } from './RichTextEditor';
import type { CardBadge, ItemCardSummary } from './sectionMeta';

interface SectionItemCardProps {
  id: string;
  summary: ItemCardSummary;
  /** Language the entry's own text is shown in. */
  locale: string;
  skillById: Map<string, SkillItem>;
  skillNameById: Map<string, string>;
  skillUsageCount: number | null;
  websiteOpen: boolean;
  isConfirmingDelete: boolean;
  onToggleWebsite: () => void;
  onEdit: () => void;
  onRequestDelete: () => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}

function badgeClassFor(badge: CardBadge): string {
  if (badge.tone === 'hard-skill') {
    return getSkillBadgeClasses(false);
  }
  if (badge.tone === 'soft-skill') {
    return getSkillBadgeClasses(true);
  }
  return 'border border-border-subtle text-text-secondary';
}

export function SectionItemCard({
  id,
  summary,
  locale,
  skillById,
  skillNameById,
  skillUsageCount,
  websiteOpen,
  isConfirmingDelete,
  onToggleWebsite,
  onEdit,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: SectionItemCardProps) {
  return (
    <article className="rounded-xl border border-border-subtle bg-surface-panel p-4 transition hover:border-accent/40">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          {summary.iconName && (
            <span
              data-testid={`focus-area-icon-${id}`}
              title={summary.iconName}
              className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-accent/20 bg-accent/10 text-accent"
            >
              <FocusAreaIconDisplay
                name={summary.iconName}
                className="h-4 w-4"
              />
            </span>
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 lang={locale} className="cursor-text select-text text-sm font-semibold text-text-primary">
                {summary.title}
              </h3>
              {summary.period && (
                <span className="cursor-text select-text rounded-full bg-surface-elevated px-2 py-0.5 font-mono text-[10px] text-text-muted">
                  {summary.period}
                </span>
              )}
              {summary.badges.map((badge) => (
                <span
                  key={badge.label}
                  className={`cursor-text select-text rounded-full px-2 py-0.5 text-[10px] font-medium ${badgeClassFor(
                    badge,
                  )}`}
                >
                  {badge.label}
                </span>
              ))}
              {skillUsageCount !== null && (
                <span className="cursor-text select-text rounded-full border border-border-subtle bg-surface-base px-2 py-0.5 font-mono text-[10px] text-text-muted">
                  {skillUsageCount === 1
                    ? '1 linked item'
                    : `${skillUsageCount} linked items`}
                </span>
              )}
            </div>
            {summary.subtitle && (
              <p lang={locale} className="cursor-text select-text text-xs text-text-secondary">
                {summary.subtitle}
              </p>
            )}
            {summary.description && (
              <p lang={locale} className="cursor-text select-text text-xs leading-relaxed text-text-muted">
                <FormattedCareerText text={summary.description} />
              </p>
            )}
            {summary.techStackRefs.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {summary.techStackRefs.map((refId) => {
                  const skill = skillById.get(refId);
                  const isSoft = isSoftSkillCategory(skill?.category);
                  return (
                    <span
                      key={refId}
                      className={`cursor-text select-text rounded-md px-1.5 py-0.5 text-[10px] font-medium ${getSkillBadgeClasses(
                        isSoft,
                      )}`}
                    >
                      {skillNameById.get(refId) ?? refId}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {summary.linkUrl && (
            <a
              href={summary.linkUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open link for ${summary.title}`}
              onClick={(e) => {
                e.preventDefault();
                void openViaTauriIfAvailable(summary.linkUrl);
              }}
              className="rounded-lg border border-border-subtle bg-surface-elevated p-1.5 text-text-muted hover:border-accent hover:text-accent"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          <button
            type="button"
            aria-label={`Edit ${summary.title}`}
            onClick={onEdit}
            className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1.5 text-[11px] font-medium text-text-primary hover:border-accent hover:text-accent"
          >
            <Pencil className="h-3 w-3" />
            Edit
          </button>
          {isConfirmingDelete ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onConfirmDelete}
                className="rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-red-700"
              >
                Confirm Delete
              </button>
              <button
                type="button"
                onClick={onCancelDelete}
                className="rounded-lg border border-border-subtle px-2 py-1.5 text-[11px] text-text-secondary"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-label={`Delete ${summary.title}`}
              onClick={onRequestDelete}
              className="rounded-lg border border-border-subtle bg-surface-elevated p-1.5 text-text-muted hover:border-red-500/40 hover:text-danger"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {summary.websiteSettings.length > 0 && (
        <div className="mt-2.5 border-t border-border-subtle/70 pt-2">
          <button
            type="button"
            aria-expanded={websiteOpen}
            onClick={onToggleWebsite}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-text-muted transition hover:text-text-primary"
          >
            {websiteOpen ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
            <Globe className="h-3 w-3" />
            <span>Website settings</span>
          </button>
          {websiteOpen && (
            <div className="mt-2 flex flex-wrap gap-2">
              {summary.websiteSettings.map((entry) => (
                <span
                  key={entry.label}
                  className="cursor-text select-text rounded-md border border-border-subtle bg-surface-base px-2 py-0.5 text-[11px] text-text-secondary"
                >
                  <span className="font-medium text-text-muted">
                    {entry.label}:
                  </span>{' '}
                  {entry.value}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
