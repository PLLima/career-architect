import { useCallback, useEffect, useState } from 'react';
import type { StudioApiClient } from '../api/client';
import type { ProfessionalProfile } from '../api/profileTypes';
import {
  loadFieldDrafts,
  rememberWritten,
  saveFieldDrafts,
  withoutDraft,
  writableText,
  writtenFields,
  type FieldDrafts,
  type LocalizedGroups,
} from '../utils/linkedinDrafts';
import { modelChoiceFields, type ModelChoice } from '../utils/modelChoice';
import { useModelRequest } from './useModelRequest';

interface UseLinkedInDraftsOptions {
  api: StudioApiClient;
  profile: ProfessionalProfile;
  model: ModelChoice;
}

/** The LinkedIn texts written by the model, in every language: asking for one, and going back. */
export function useLinkedInDrafts({ api, profile, model }: UseLinkedInDraftsOptions) {
  const [drafts, setDrafts] = useState<FieldDrafts>(loadFieldDrafts);
  const { busyKey, error, run, stop } = useModelRequest('The text could not be written.');

  useEffect(() => saveFieldDrafts(drafts), [drafts]);

  /** Write the texts of `blockId`; `stored` holds its Career Database version. */
  const write = async (blockId: string, stored: LocalizedGroups) => {
    const target = writableText(blockId);
    if (!target) {
      return;
    }
    const draft = await run(blockId, (signal) =>
      api.draftLinkedInText({ ...target, ...modelChoiceFields(model) }, signal),
    );
    if (!draft) {
      return;
    }
    const written = writtenFields(target.section, draft, profile);
    setDrafts((prev) => rememberWritten(prev, blockId, written, stored, draft.warnings));
  };

  const discard = useCallback((blockId: string, fieldKey: string) => {
    setDrafts((prev) => withoutDraft(prev, blockId, fieldKey));
  }, []);

  return { drafts, writingId: busyKey, error, write, stop, discard };
}
