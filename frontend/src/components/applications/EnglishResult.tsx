import type { EnglishRun } from '../../hooks/useEnglishTexts';

/** What a model wrote that was not used, or why nothing was written. */
export function EnglishResult({ run }: { run: EnglishRun }) {
  return (
    <>
      {run.leftOut.length > 0 && (
        <div
          role="status"
          className="cursor-text select-text rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs wrap-anywhere text-warning"
        >
          <ul className="space-y-1">
            {run.leftOut.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      {run.error && (
        <p
          role="alert"
          className="cursor-text select-text rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-danger"
        >
          {run.error}
        </p>
      )}
    </>
  );
}
