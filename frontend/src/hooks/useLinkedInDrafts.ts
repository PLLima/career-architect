import { useCallback, useEffect, useState } from 'react';
import type { StudioApiClient } from '../api/client';
import type { ProfessionalProfile, ProfileLocale } from '../api/profileTypes';
import {
  loadFieldDrafts,
  saveFieldDrafts,
  writableText,
  writtenFields,
  type FieldDrafts,
} from '../utils/linkedinDrafts';
import type { LinkedInGroup } from '../utils/linkedinExport';
import { snapshotKey } from '../utils/linkedinSnapshot';
import { modelChoiceFields, type ModelChoice } from '../utils/modelChoice';
import { useModelRequest } from './useModelRequest';

interface UseLinkedInDraftsOptions {
  api: StudioApiClient;
  profile: ProfessionalProfile;
  locale: ProfileLocale;
  model: ModelChoice;
}

/** The LinkedIn texts written by the model: asking for one, and going back. */
export function useLinkedInDrafts({ api, profile, locale, model }: UseLinkedInDraftsOptions) {
  const [drafts, setDrafts] = useState<FieldDrafts>(loadFieldDrafts);
  const { busyKey, error, run, stop } = useModelRequest('The text could not be written.');

  useEffect(() => saveFieldDrafts(drafts), [drafts]);

  /** Write the texts of `blockId`; `groups` hold its Career Database version. */
  const write = async (blockId: string, groups: readonly LinkedInGroup[]) => {
    const target = writableText(blockId);
    if (!target) {
      return;
    }
    const draft = await run(blockId, (signal) =>
      api.draftLinkedInText({ ...target, locale, ...modelChoiceFields(model) }, signal),
    );
    if (!draft) {
      return;
    }
    const stored = groups.flatMap((group) => group.blocks).find((block) => block.id === blockId);
    const written = Object.entries(writtenFields(target.section, draft, profile, locale));
    setDrafts((prev) => ({
      ...prev,
      ...Object.fromEntries(
        written.map(([key, text], index) => [
          snapshotKey(locale, blockId, key),
          {
            text,
            base: stored?.fields.find((field) => field.key === key)?.text ?? '',
            // They are about the whole block: once, under its last text.
            warnings: index === written.length - 1 ? draft.warnings : [],
          },
        ]),
      ),
    }));
  };

  const discard = useCallback((key: string) => {
    setDrafts((prev) => Object.fromEntries(Object.entries(prev).filter(([other]) => other !== key)));
  }, []);

  return { drafts, writingId: busyKey, error, write, stop, discard };
}
