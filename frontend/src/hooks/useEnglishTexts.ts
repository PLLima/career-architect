import { useCallback, useState } from 'react';
import type { Application } from '../api/applicationTypes';
import type { StudioApiClient } from '../api/client';
import { parseStudioError } from '../utils/errorDisplay';
import { errorMessage } from '../utils/errorMessage';
import { type ModelChoice, modelChoiceFields } from '../utils/modelChoice';

/** The texts of one application being put in English, or how that went. */
export interface EnglishRun {
  isRunning: boolean;
  /** What a model wrote and the app did not use, in words for the user. */
  leftOut: string[];
  error: string;
}

/** Puts one application in English; gives it back, or `null` when that did not work. */
export type WriteEnglish = (
  id: string,
  model: ModelChoice,
  signal?: AbortSignal,
) => Promise<Application | null>;

/**
 * Puts the texts of applications in English, one request for each. It goes on when the
 * view is left. Nothing is stored before the whole answer is there, so stopping at any
 * moment only means asking again.
 */
export function useEnglishTexts(api: StudioApiClient) {
  const [runs, setRuns] = useState<Record<string, EnglishRun>>({});
  const [stored, setStored] = useState<Application | null>(null);

  const write: WriteEnglish = useCallback(
    async (id, model, signal) => {
      const report = (run: Partial<EnglishRun>) =>
        setRuns((prev) => ({
          ...prev,
          [id]: { isRunning: false, leftOut: [], error: '', ...run },
        }));
      report({ isRunning: true });
      try {
        const { brief, texts, left_out: leftOut } = await api.draftApplicationEnglish(
          id,
          modelChoiceFields(model),
          signal,
        );
        const written = await api.putApplicationInEnglish(id, { brief, texts });
        setStored(written);
        report({ leftOut });
        return written;
      } catch (err) {
        if (signal?.aborted) {
          report({});
          return null;
        }
        const { title, summary } = parseStudioError(
          errorMessage(err, 'The texts could not be put in English.'),
        );
        report({ error: `${title}: ${summary}` });
        return null;
      }
    },
    [api],
  );

  return { runs, stored, write };
}
