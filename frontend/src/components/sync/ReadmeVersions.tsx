import { Columns2, Eye, FileCode2, FilePenLine, Github } from 'lucide-react';
import { type ReactNode, useId, useMemo, useState } from 'react';
import type { GitHubProfileReadme } from '../../api/githubTypes';
import { SYNCED_SCROLL, useSyncedScroll } from '../../hooks/useSyncedScroll';
import { README_IMAGE_HOSTS, renderReadmePreview } from '../../utils/readmePreview';
import { LayoutToggle, type LayoutOption } from '../ui/LayoutToggle';
import { SegmentedTabs, TabPanel, type SegmentedTab } from '../ui/SegmentedTabs';
import { togglePillClass } from '../ui/togglePill';
import { ReadmePreview } from './ReadmePreview';

interface ReadmeVersionsProps {
  /** The README to publish, editable as Markdown. */
  content: string;
  onEdit: (content: string) => void;
  /** The README on GitHub; null while it loads. */
  current: GitHubProfileReadme | null;
  /** The language of the README to publish. */
  locale: string;
}

type VersionTab = 'suggested' | 'current' | 'both';
type ReadmeFormat = 'markdown' | 'preview';

const VERSION_TABS: readonly SegmentedTab<VersionTab>[] = [
  { value: 'suggested', label: 'Suggested', icon: FilePenLine },
  { value: 'current', label: 'Current on GitHub', icon: Github },
  { value: 'both', label: 'Side by side', icon: Columns2 },
];

const FORMATS: readonly LayoutOption<ReadmeFormat>[] = [
  { value: 'markdown', label: 'Markdown', icon: FileCode2 },
  { value: 'preview', label: 'Preview', icon: Eye },
];

// One height for every view, so nothing jumps and two versions line up.
const VIEW_HEIGHT = 'h-[30rem]';
const MARKDOWN_CLASS = `block w-full rounded-xl border border-border-subtle bg-surface-base px-3 py-2 font-mono text-[11px] leading-relaxed ${VIEW_HEIGHT}`;

/** One of two versions shown next to each other, under its name. */
function Side({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <p className="cursor-text select-text text-[11px] font-semibold text-text-secondary">
        {title}
      </p>
      {children}
    </div>
  );
}

/**
 * The README to publish and the one on GitHub, one at a time or side by side,
 * each as Markdown or rendered roughly as GitHub shows it. Side by side, both
 * scroll together. Badges stay text until the user loads them, since loading
 * tells their site the computer's address.
 */
export function ReadmeVersions({ content, onEdit, current, locale }: ReadmeVersionsProps) {
  const [tab, setTab] = useState<VersionTab>('suggested');
  const [format, setFormat] = useState<ReadmeFormat>('markdown');
  const [loadImages, setLoadImages] = useState(false);
  const tabsId = useId();
  const scrollTogether = useSyncedScroll();

  const rendered = format === 'preview';
  const published = current?.exists ? current.content : null;
  const suggestedPreview = useMemo(
    () => (rendered && tab !== 'current' ? renderReadmePreview(content, loadImages) : null),
    [rendered, tab, content, loadImages],
  );
  const currentPreview = useMemo(
    () =>
      rendered && tab !== 'suggested' && published !== null
        ? renderReadmePreview(published, loadImages)
        : null,
    [rendered, tab, published, loadImages],
  );
  const hasBadges = [suggestedPreview, currentPreview].some(
    (preview) => (preview?.loadableImages ?? 0) > 0,
  );
  const hosts = README_IMAGE_HOSTS.join(', ');

  const suggestedView = suggestedPreview ? (
    <ReadmePreview
      readme={suggestedPreview}
      label="Preview of the README to publish"
      lang={locale}
      className={VIEW_HEIGHT}
    />
  ) : (
    <textarea
      {...SYNCED_SCROLL}
      aria-label="README to publish"
      lang={locale}
      value={content}
      readOnly={!current}
      onChange={(event) => onEdit(event.target.value)}
      spellCheck={false}
      className={`${MARKDOWN_CLASS} resize-y text-text-primary focus:border-accent focus:outline-none`}
    />
  );
  const currentView =
    published === null ? (
      <p className="cursor-text select-text rounded-xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-muted">
        {current ? 'There is no profile README yet.' : 'Loading your current README…'}
      </p>
    ) : currentPreview ? (
      <ReadmePreview
        readme={currentPreview}
        label="Preview of the current README on GitHub"
        className={VIEW_HEIGHT}
      />
    ) : (
      <pre
        {...SYNCED_SCROLL}
        role="region"
        tabIndex={0}
        aria-label="Current README on GitHub"
        className={`${MARKDOWN_CLASS} cursor-text select-text overflow-auto whitespace-pre-wrap wrap-anywhere text-text-secondary`}
      >
        {published}
      </pre>
    );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedTabs
          label="README version"
          idBase={tabsId}
          tabs={VERSION_TABS}
          value={tab}
          onChange={setTab}
        />
        <LayoutToggle
          label="Show the README as"
          options={FORMATS}
          value={format}
          onChange={setFormat}
        />
      </div>
      <TabPanel idBase={tabsId} value={tab} className="@container space-y-2">
        {hasBadges && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="cursor-text select-text text-[11px] text-text-muted">
              {loadImages
                ? `Badges are loaded from ${hosts}.`
                : `Badges show as text: loading them lets ${hosts} see your address.`}
            </p>
            <button
              type="button"
              aria-pressed={loadImages}
              onClick={() => setLoadImages((on) => !on)}
              className={togglePillClass(loadImages)}
            >
              Load badges
            </button>
          </div>
        )}
        {tab === 'suggested' && suggestedView}
        {tab === 'current' && currentView}
        {tab === 'both' && (
          <div className="grid gap-3 @2xl:grid-cols-2" onScrollCapture={scrollTogether}>
            <Side title="Current on GitHub">{currentView}</Side>
            <Side title="Suggested">{suggestedView}</Side>
          </div>
        )}
      </TabPanel>
    </div>
  );
}
