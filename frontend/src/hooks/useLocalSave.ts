import { useState } from 'react';
import { errorMessage } from '../utils/errorMessage';
import type { LocalExportResult } from '../utils/localExport';

/** The state of saving files to a folder: which save runs, and how the last one went. */
export function useLocalSave() {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [result, setResult] = useState<LocalExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Runs one save under `key`; a cancelled folder picker changes nothing. */
  const save = async (key: string, run: () => Promise<LocalExportResult | null>) => {
    setBusyKey(key);
    setError(null);
    try {
      const saved = await run();
      if (saved) {
        setResult(saved);
      }
    } catch (err) {
      setResult(null);
      setError(errorMessage(err, 'The files could not be saved.'));
    } finally {
      setBusyKey(null);
    }
  };

  return {
    busyKey,
    result,
    error,
    save,
    dismiss: () => {
      setResult(null);
      setError(null);
    },
  };
}
