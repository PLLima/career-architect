import { useCallback, useRef, useState } from 'react';
import type { Application } from '../api/applicationTypes';
import { ApiError, type StudioApiClient } from '../api/client';
import { announce } from '../utils/announce';
import { parseStudioError } from '../utils/errorDisplay';
import { errorMessage } from '../utils/errorMessage';
import { type ModelChoice, modelChoiceFields } from '../utils/modelChoice';

/** The texts of one application being put in English, or how that went. */
export interface EnglishRun {
  isRunning: boolean;
  /** Only the standard form of its posting is written, in the place of the one that is there. */
  isRenewal: boolean;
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
  const running = useRef(new Set<string>());
  const renewals = useRef(new Map<string, AbortController>());

  const run = useCallback(
    async (id: string, model: ModelChoice, isRenewal: boolean, signal?: AbortSignal) => {
      if (running.current.has(id)) {
        return null;
      }
      running.current.add(id);
      const report = (now: Partial<EnglishRun>) =>
        setRuns((prev) => ({
          ...prev,
          [id]: { isRunning: false, isRenewal, leftOut: [], error: '', ...now },
        }));
      report({ isRunning: true });
      try {
        const { left_out: leftOut, brief, brief_basis, replaces, texts } =
          await api.draftApplicationEnglish(
            id,
            { ...modelChoiceFields(model), ...(isRenewal && { renews_form: true }) },
            signal,
          );
        signal?.throwIfAborted();
        const written = await api.putApplicationInEnglish(id, {
          brief,
          brief_basis,
          replaces,
          texts,
        });
        setStored(written);
        report({ leftOut });
        return written;
      } catch (err) {
        if (signal?.aborted) {
          report({});
          return null;
        }
        if (err instanceof ApiError && err.status === 409) {
          // What was changed meanwhile, in another window, shows together with the reason.
          const now = await api.fetchApplications().catch(() => []);
          setStored(now.find((application) => application.id === id) ?? null);
        }
        const { title, summary } = parseStudioError(
          errorMessage(
            err,
            isRenewal
              ? 'The standard form could not be written again.'
              : 'The texts could not be put in English.',
          ),
        );
        report({ error: `${title}: ${summary}` });
        return null;
      } finally {
        running.current.delete(id);
      }
    },
    [api],
  );

  const write: WriteEnglish = useCallback(
    (id, model, signal) => run(id, model, false, signal),
    [run],
  );

  /** Writes the standard form of a posting once more. The old one stays until the new one is there. */
  const renew = useCallback(
    async ({ id, posting }: Application, model: ModelChoice) => {
      const controller = new AbortController();
      renewals.current.set(id, controller);
      const written = await run(id, model, true, controller.signal);
      if (written) {
        announce(`The standard form of ${posting.title} was written again.`);
      } else if (controller.signal.aborted) {
        announce('The writing was stopped. The standard form is as it was.');
      }
    },
    [run],
  );

  const stopRenewal = useCallback((id: string) => renewals.current.get(id)?.abort(), []);

  return { runs, stored, write, renew, stopRenewal };
}
