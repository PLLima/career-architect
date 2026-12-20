import { Check, Copy } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ProfessionalProfile, ProfileLocale } from '../../api/profileTypes';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import { type PostSource, buildAnnouncementPost, postSources } from '../../utils/linkedinPosts';
import { LINKEDIN_LIMITS } from '../../utils/linkedinStyle';
import { getSectionLabel } from '../database/sectionMeta';
import { SelectMenu } from '../ui/SelectMenu';
import { CharacterCount } from './LinkedInFieldRow';
import { copyButtonClass } from './syncStyles';

/** Drafts an announcement post about one entry, to edit and copy. */
export function LinkedInPostPanel({
  profile,
  locale,
}: {
  profile: ProfessionalProfile;
  locale: ProfileLocale;
}) {
  const [postSourceKey, setPostSourceKey] = useState('');
  // The user's edits to the post draft; null follows the generated draft.
  const [postEdit, setPostEdit] = useState<string | null>(null);
  const [draftLocale, setDraftLocale] = useState(locale);
  if (draftLocale !== locale) {
    setDraftLocale(locale);
    setPostEdit(null);
  }
  const { copiedKey, failedKey, copy } = useCopyFeedback();
  const sources = useMemo(() => postSources(profile, locale), [profile, locale]);
  const sourceKey = (source: PostSource) => `${source.section}:${source.id}`;
  const activeSource = sources.find((source) => sourceKey(source) === postSourceKey) ?? sources[0];
  const generatedPost = activeSource ? buildAnnouncementPost(profile, activeSource, locale) : '';
  const post = postEdit ?? generatedPost;

  return (
    <section className="space-y-3 rounded-2xl border border-border-subtle bg-surface-panel p-4">
      <h3 className="cursor-text select-text text-sm font-semibold text-text-primary">
        Announcement post draft
      </h3>
      {sources.length === 0 ? (
        <p className="cursor-text select-text text-xs text-text-muted">
          Add a project, experience, education entry, achievement or volunteering role to draft
          a post about it.
        </p>
      ) : (
        <>
          <SelectMenu
            ariaLabel="Entry to announce"
            value={activeSource ? sourceKey(activeSource) : ''}
            options={sources.map((source) => ({
              value: sourceKey(source),
              label: `${getSectionLabel(source.section)} · ${source.label}`,
            }))}
            onChange={(next) => {
              setPostSourceKey(next);
              setPostEdit(null);
            }}
          />
          <textarea
            aria-label="Post draft"
            value={post}
            onChange={(event) => setPostEdit(event.target.value)}
            rows={12}
            className="w-full resize-y rounded-xl border border-border-subtle bg-surface-base px-3 py-2 text-xs leading-relaxed text-text-primary focus:border-accent focus:outline-none"
          />
          <p className="text-[11px] text-text-muted">
            LinkedIn allows {LINKEDIN_LIMITS.post.toLocaleString('en-US')} characters per post,
            mentions and hashtags included. A post in several languages shares that total, so keep
            each language under its share (about 3,333 characters each for three).
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CharacterCount length={post.length} limit={LINKEDIN_LIMITS.post} />
            <span className="flex items-center gap-2">
              {postEdit !== null && (
                <button
                  type="button"
                  onClick={() => setPostEdit(null)}
                  className={copyButtonClass}
                >
                  Discard my edits
                </button>
              )}
              <button
                type="button"
                aria-label="Copy post"
                disabled={!post.trim()}
                onClick={() => void copy('post', post)}
                className={copyButtonClass}
              >
                {copiedKey === 'post' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedKey === 'post' ? 'Copied' : failedKey === 'post' ? 'Copy failed' : 'Copy'}
              </button>
            </span>
          </div>
        </>
      )}
    </section>
  );
}
