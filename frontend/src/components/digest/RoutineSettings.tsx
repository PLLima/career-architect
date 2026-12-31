import { useId, useRef, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { Digest, DigestRoutine } from '../../api/digestTypes';
import { errorMessage } from '../../utils/errorMessage';
import { choiceCardClass } from '../ui/choiceCard';

const CHOICES: { key: keyof DigestRoutine; title: string; about: string }[] = [
  {
    key: 'starts_by_itself',
    title: 'Look for jobs once a day by itself',
    about:
      'It starts when you open the Job Digest for the first time on a day. Without it, you start every look yourself.',
  },
  {
    key: 'reads_all',
    title: 'Read every list in use',
    about:
      'It takes much longer. Without it, a look reads the lists that fit your countries and fields of work, and a few of the others in turn.',
  },
];

interface RoutineSettingsProps {
  api: StudioApiClient;
  /** As it is stored. */
  routine: DigestRoutine;
  replace: (digest: Digest) => void;
}

/** When the app looks, and how much it reads then. Each choice is stored at once. */
export function RoutineSettings({ api, routine, replace }: RoutineSettingsProps) {
  const titleId = useId();
  // What was chosen, until the service has stored it: one change after the other.
  const [chosen, setChosen] = useState<DigestRoutine | null>(null);
  const [error, setError] = useState('');
  const latest = useRef<DigestRoutine | null>(null);
  const queue = useRef(Promise.resolve());
  const shown = chosen ?? routine;

  const change = (key: keyof DigestRoutine, isOn: boolean) => {
    const { starts_by_itself, reads_all } = shown;
    const next = { starts_by_itself, reads_all, [key]: isOn };
    latest.current = next;
    setChosen(next);
    setError('');
    queue.current = queue.current.then(async () => {
      try {
        replace(await api.updateDigestRoutine(next));
      } catch (err) {
        setError(errorMessage(err, 'The change could not be saved.'));
      }
      if (latest.current === next) {
        setChosen(null);
      }
    });
  };

  return (
    <section aria-labelledby={titleId} className="@container space-y-2">
      <h3
        id={titleId}
        className="cursor-text select-text text-sm font-semibold text-text-primary"
      >
        When and how much
      </h3>
      <div className="grid gap-2.5 @2xl:grid-cols-2">
        {CHOICES.map(({ key, title, about }) => (
          <label key={key} className={`items-start ${choiceCardClass(shown[key])}`}>
            <input
              type="checkbox"
              checked={shown[key]}
              onChange={(event) => change(key, event.target.checked)}
              className="mt-0.5 accent-accent"
            />
            <span className="min-w-0">
              <span className="block font-medium">{title}</span>
              <span className="block text-[11px] leading-relaxed text-text-muted">{about}</span>
            </span>
          </label>
        ))}
      </div>
      {error && (
        <p role="alert" className="cursor-text select-text text-xs wrap-anywhere text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
