import { useCallback, useRef, useState } from 'react';
import type { Application } from '../api/applicationTypes';
import type { StudioApiClient } from '../api/client';
import { hasBrief } from '../components/applications/applicationMeta';
import { matchLabel } from '../components/applications/matchMeta';
import { announce } from '../utils/announce';
import { parseStudioError } from '../utils/errorDisplay';
import { errorMessage } from '../utils/errorMessage';
import { type ModelChoice, modelChoiceFields } from '../utils/modelChoice';
import type { WriteEnglish } from './useEnglishTexts';

/** The match of one application being checked, or why that did not work. */
export interface MatchRun {
  isRunning: boolean;
  /** The posting is put in its standard form first. */
  isWritingForm: boolean;
  error: string;
}

/**
 * Checks how well applications match, one request for each. It goes on when the view is left.
 * The service stores a result in one write, and none after the connection is closed, so
 * stopping at any moment only means asking again.
 */
export function useMatchChecks(api: StudioApiClient, writeEnglish: WriteEnglish) {
  const [runs, setRuns] = useState<Record<string, MatchRun>>({});
  const [stored, setStored] = useState<Application | null>(null);
  const controllers = useRef(new Map<string, AbortController>());

  const check = useCallback(
    async ({ id, posting }: Application, model: ModelChoice) => {
      if (controllers.current.has(id)) {
        return;
      }
      const controller = new AbortController();
      const { signal } = controller;
      controllers.current.set(id, controller);
      const report = (run: Partial<MatchRun>) =>
        setRuns((prev) => ({
          ...prev,
          [id]: { isRunning: false, isWritingForm: false, error: '', ...run },
        }));
      try {
        if (!hasBrief(posting.brief)) {
          report({ isRunning: true, isWritingForm: true });
          if (!(await writeEnglish(id, model, signal)) && !signal.aborted) {
            report({
              error:
                'The match was not checked, because the job posting could not be put in its standard form.',
            });
            return;
          }
        }
        signal.throwIfAborted();
        report({ isRunning: true });
        const checked = await api.checkApplicationMatch(id, modelChoiceFields(model), signal);
        setStored(checked);
        report({});
        const label = checked.match && matchLabel(checked.match);
        announce(`The match of ${posting.title} was checked. ${label || 'It has no number'}.`);
      } catch (err) {
        if (signal.aborted) {
          report({});
          announce('The check was stopped.');
          return;
        }
        const { title, summary } = parseStudioError(
          errorMessage(err, 'The match could not be checked.'),
        );
        report({ error: `${title}: ${summary}` });
      } finally {
        controllers.current.delete(id);
      }
    },
    [api, writeEnglish],
  );

  const stop = useCallback((id: string) => controllers.current.get(id)?.abort(), []);

  return { runs, stored, check, stop };
}
