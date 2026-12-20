import { Check, Copy } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { ProfessionalProfile, ProfileLocale } from '../../api/profileTypes';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import { useModelRequest } from '../../hooks/useModelRequest';
import { careerRichTextToHtml } from '../../utils/careerRichText';
import { postMedia } from '../../utils/linkedinMedia';
import {
  loadSavedPosts,
  saveSavedPosts,
  type SavedPost,
  type SavedPosts,
} from '../../utils/linkedinPostStore';
import {
  POST_LOCALES,
  assemblePost,
  postLinks,
  postLocaleName,
  postSources,
  storedPost,
  writtenLocales,
  type PostSource,
} from '../../utils/linkedinPosts';
import { LINKEDIN_LIMITS } from '../../utils/linkedinStyle';
import { modelChoiceFields, type ModelChoice } from '../../utils/modelChoice';
import { richToPlain } from '../../utils/profileExport';
import { richToBoldLetters } from '../../utils/unicodeBold';
import { RichTextEditor } from '../database/RichTextEditor';
import { getSectionLabel } from '../database/sectionMeta';
import { SelectMenu } from '../ui/SelectMenu';
import { togglePillClass } from '../ui/togglePill';
import { CharacterCount } from './LinkedInFieldRow';
import { MediaIdeas } from './MediaIdeas';
import { DraftWarnings, WriteWithAiButton } from './WriteWithAiButton';
import { copyButtonClass, panelCard } from './syncStyles';

interface LinkedInPostPanelProps {
  api: StudioApiClient;
  profile: ProfessionalProfile;
  locale: ProfileLocale;
  model: ModelChoice;
}

const inputClass =
  'w-full resize-y rounded-xl border border-border-subtle bg-surface-base px-3 py-2 text-xs leading-relaxed text-text-primary focus:border-accent focus:outline-none disabled:opacity-60';
const labelClass = 'block text-[11px] font-semibold text-text-secondary';

const sourceKey = (source: PostSource) => `${source.section}:${source.id}`;

const splitLinks = (text: string) => text.split(/\s+/).filter(Boolean);

/** Drafts an announcement post about one entry, in several languages, to edit and copy. */
export function LinkedInPostPanel(props: LinkedInPostPanelProps) {
  const { profile, locale } = props;
  const [selected, setSelected] = useState('');
  const sources = useMemo(() => postSources(profile, locale), [profile, locale]);
  const source = sources.find((entry) => sourceKey(entry) === selected) ?? sources[0];

  return (
    <section aria-labelledby="linkedin-post-title" className={panelCard}>
      <div>
        <h3
          id="linkedin-post-title"
          className="cursor-text select-text text-sm font-semibold text-text-primary"
        >
          Announcement post draft
        </h3>
        <p className="mt-0.5 cursor-text select-text text-[11px] text-text-muted">
          Posting with others? Invite them as collaborators: the text says “we” so that it reads
          well on every timeline. Tag people and organizations after pasting, because tags are not
          part of a copy.
        </p>
      </div>
      {source ? (
        <>
          <SelectMenu
            ariaLabel="Entry to announce"
            value={sourceKey(source)}
            options={sources.map((entry) => ({
              value: sourceKey(entry),
              label: `${getSectionLabel(entry.section)} · ${entry.label}`,
            }))}
            onChange={setSelected}
          />
          <PostEditor key={sourceKey(source)} {...props} source={source} />
        </>
      ) : (
        <p className="cursor-text select-text text-xs text-text-muted">
          Add a project, experience, education entry, achievement or volunteering role to draft a
          post about it.
        </p>
      )}
    </section>
  );
}

function PostEditor({
  api,
  profile,
  model,
  source,
}: LinkedInPostPanelProps & { source: PostSource }) {
  const [posts, setPosts] = useState<SavedPosts>(loadSavedPosts);
  const [boldLetters, setBoldLetters] = useState(false);
  const { copiedKey, failedKey, copy } = useCopyFeedback();
  const { busyKey, error, run, stop } = useModelRequest('The post could not be written.');
  const key = sourceKey(source);

  useEffect(() => saveSavedPosts(posts), [posts]);

  const saved: SavedPost = posts[key] ?? {};
  const change = (patch: SavedPost) =>
    setPosts((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));

  const locales = saved.locales ?? writtenLocales(profile, source);
  const linksText = saved.links ?? postLinks(profile, source).join('\n');
  const links = splitLinks(linksText);
  const content = saved.content ?? storedPost(profile, source);
  const missing = locales.filter((locale) => !content.languages[locale]);
  const post = saved.edit ?? assemblePost(content, source.section, locales, links);
  const edited = saved.edit !== undefined;
  const writing = busyKey !== null;

  const toggleLocale = (locale: ProfileLocale) => {
    const next = POST_LOCALES.filter((code) =>
      code === locale ? !locales.includes(code) : locales.includes(code),
    );
    if (next.length > 0) {
      change({ locales: next });
    }
  };

  const write = async () => {
    const draft = await run(key, (signal) =>
      api.draftLinkedInPost(
        {
          section: source.section,
          item_id: source.id,
          locales,
          notes: saved.notes ?? '',
          ...modelChoiceFields(model),
        },
        signal,
      ),
    );
    if (draft) {
      const { languages, hashtags, warnings } = draft;
      change({ content: { languages, hashtags }, warnings });
    }
  };

  const copyPost = () =>
    boldLetters
      ? copy('post', richToBoldLetters(post))
      : copy('post', richToPlain(post), careerRichTextToHtml(post));

  return (
    <>
      <div className="space-y-1">
        <span className={labelClass}>Languages in the post</span>
        <div role="group" aria-label="Languages in the post" className="flex flex-wrap gap-1.5">
          {POST_LOCALES.map((locale) => (
            <button
              key={locale}
              type="button"
              aria-pressed={locales.includes(locale)}
              disabled={edited || writing}
              onClick={() => toggleLocale(locale)}
              className={`${togglePillClass(locales.includes(locale))} disabled:cursor-not-allowed disabled:opacity-60`}
            >
              {postLocaleName(locale)}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className={labelClass}>Links at the end (one per line)</span>
          <textarea
            value={linksText}
            rows={3}
            disabled={edited || writing}
            placeholder="Demo video, code, website"
            onChange={(event) => change({ links: event.target.value })}
            className={inputClass}
          />
        </label>
        <label className="space-y-1">
          <span className={labelClass}>Anything to include? (optional)</span>
          <textarea
            value={saved.notes ?? ''}
            rows={3}
            maxLength={4000}
            disabled={edited || writing}
            placeholder="Teammates, people to thank, a story from the event"
            onChange={(event) => change({ notes: event.target.value })}
            className={inputClass}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <WriteWithAiButton
          subject={source.label}
          again={saved.content !== undefined}
          writing={writing}
          disabled={edited}
          onWrite={() => void write()}
          onStop={stop}
        />
        {saved.content && !edited && !writing && (
          <button
            type="button"
            onClick={() => change({ content: undefined, warnings: undefined })}
            className={copyButtonClass}
          >
            Use my Career Database text
          </button>
        )}
        {edited && (
          <span className="text-[11px] text-text-muted">
            Discard your edits to change the languages, the links or to write again.
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="cursor-text select-text text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {missing.length > 0 && !edited && (
        <p className="text-[11px] text-amber-700 dark:text-amber-400">
          Not written yet: {missing.map(postLocaleName).join(', ')}. Write again to add it.
        </p>
      )}
      <DraftWarnings warnings={saved.warnings ?? []} />
      <RichTextEditor
        ariaLabel="Post draft"
        value={post}
        onChange={(edit) => change({ edit })}
        disabled={writing}
        multiline
      />
      <p className="text-[11px] text-text-muted">
        LinkedIn allows {LINKEDIN_LIMITS.post.toLocaleString('en-US')} characters per post, tags
        and hashtags included, shared by every language in it.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CharacterCount length={richToPlain(post).length} limit={LINKEDIN_LIMITS.post} />
        <span className="flex flex-wrap items-center gap-2">
          {edited && (
            <button
              type="button"
              onClick={() => change({ edit: undefined })}
              className={copyButtonClass}
            >
              Discard my edits
            </button>
          )}
          <button
            type="button"
            aria-label="Copy post"
            disabled={!post.trim() || writing}
            onClick={() => void copyPost()}
            className={copyButtonClass}
          >
            {copiedKey === 'post' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copiedKey === 'post' ? 'Copied' : failedKey === 'post' ? 'Copy failed' : 'Copy'}
          </button>
        </span>
      </div>
      <label className="flex items-start gap-2 text-[11px] text-text-secondary">
        <input
          type="checkbox"
          checked={boldLetters}
          onChange={(event) => setBoldLetters(event.target.checked)}
          className="mt-0.5 accent-accent"
        />
        <span>
          Copy bold text as special letters. Use it only if LinkedIn drops the bold when you paste:
          screen readers and search do not read these letters well.
        </span>
      </label>
      <MediaIdeas ideas={postMedia(links)} title="What to attach" />
    </>
  );
}
