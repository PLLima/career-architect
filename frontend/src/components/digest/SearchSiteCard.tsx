import {
  BriefcaseBusiness,
  CircleHelp,
  ExternalLink,
  MapPin,
  Tag,
} from 'lucide-react';
import { useId, useState } from 'react';
import type { PreparedSearch, SearchSite } from '../../api/digestTypes';
import { countOf } from '../../utils/countOf';
import { initialsOf } from '../../utils/initials';
import { EntryCard } from '../ui/EntryCard';
import { Fact } from '../ui/Fact';
import { Pill } from '../ui/Pill';
import { someOf } from './digestMeta';
import { WHY_CLOSED } from './searchBrowse';

/** So many searches of a site are always shown. */
const SHOWN = 4;

const LINK_CLASS =
  'inline-flex max-w-full items-start gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1 text-xs font-medium text-text-primary transition-colors hover:border-accent hover:text-accent';

/** One prepared search, which opens in the browser. */
function SearchLink({ search, site }: { search: PreparedSearch; site: string }) {
  return (
    <a
      href={search.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open Search: ${search.label}, ${site}`}
      className={LINK_CLASS}
    >
      <ExternalLink aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{search.label}</span>
    </a>
  );
}

/** A site that a person opens: what it is for, and a link for each search. */
export function SearchSiteCard({
  site,
  headingLevel,
}: {
  site: SearchSite;
  headingLevel: 'h3' | 'h4';
}) {
  const { name, countries, fields, searches, why, note, url } = site;
  const titleId = useId();
  const [showsAll, setShowsAll] = useState(false);
  const hidden = searches.length - SHOWN;
  const reason = WHY_CLOSED[why];
  return (
    <EntryCard
      titleId={titleId}
      headingLevel={headingLevel}
      title={name}
      mark={initialsOf(name)}
      facts={
        <>
          <Fact icon={BriefcaseBusiness}>
            {site.kind === 'employer' ? 'Employer' : 'Job site'}
          </Fact>
          <Fact icon={MapPin}>{countries.length > 0 ? someOf(countries) : 'Worldwide'}</Fact>
          {fields.length > 0 && <Fact icon={Tag}>{someOf(fields)}</Fact>}
        </>
      }
      pills={
        <>
          <Pill icon={reason.icon}>{reason.label}</Pill>
          {!site.is_tried && (
            <Pill icon={CircleHelp} tone="yours">
              Address never tried
            </Pill>
          )}
        </>
      }
    >
      <div className="mt-3 space-y-2">
        {note && (
          <p className="cursor-text select-text text-xs leading-relaxed wrap-anywhere text-text-secondary">
            {note}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {searches.length === 0 ? (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open the Site: ${name}`}
              className={LINK_CLASS}
            >
              <ExternalLink aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0" />
              Open the Site
            </a>
          ) : (
            (showsAll ? searches : searches.slice(0, SHOWN)).map((search) => (
              <SearchLink key={`${search.label} ${search.url}`} search={search} site={name} />
            ))
          )}
          {hidden > 0 && (
            <button
              type="button"
              aria-expanded={showsAll}
              aria-describedby={titleId}
              onClick={() => setShowsAll(!showsAll)}
              className="cursor-pointer text-xs text-text-muted underline decoration-border-subtle underline-offset-2 transition-colors hover:text-text-primary hover:decoration-current"
            >
              {showsAll ? 'Fewer searches' : countOf(hidden, 'more search', 'more searches')}
            </button>
          )}
        </div>
      </div>
    </EntryCard>
  );
}
