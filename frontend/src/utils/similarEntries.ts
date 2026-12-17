/**
 * Duplicate detection for new Career Database entries: look up stored entries
 * resembling a new one, and merge the new one into the entry the user chose
 * to update instead.
 */
import type { StudioApiClient } from '../api/client';
import type { ProfileSectionName, SimilarEntry } from '../api/profileTypes';

type Json = unknown;

/**
 * Stored entries identical or similar to `payload`, best first. A failed
 * lookup returns none: it must never block saving, and the save itself
 * reports an invalid entry.
 */
export async function lookupSimilarEntries(
  api: Pick<StudioApiClient, 'findSimilarEntries'>,
  section: ProfileSectionName,
  payload: Record<string, unknown>,
): Promise<SimilarEntry[]> {
  try {
    return (await api.findSimilarEntries(section, payload)).matches;
  } catch {
    return [];
  }
}

const isRecord = (value: Json): value is Record<string, Json> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const isEmpty = (value: Json): boolean =>
  value === undefined ||
  value === null ||
  (typeof value === 'string' && value.trim() === '') ||
  (Array.isArray(value) && value.every(isEmpty)) ||
  (isRecord(value) && Object.values(value).every(isEmpty));

function mergeValue(existing: Json, incoming: Json, key: string): Json {
  if (isEmpty(incoming)) {
    return existing;
  }
  if (key === 'techStackRefs' && Array.isArray(existing) && Array.isArray(incoming)) {
    return [...new Set([...existing, ...incoming])];
  }
  if (isRecord(existing) && isRecord(incoming)) {
    return mergeEntries(existing, incoming);
  }
  return incoming;
}

/**
 * Merge a new entry into a stored one: the new entry's filled-in values win
 * (per locale for localized text), anything it leaves empty keeps the stored
 * value, linked skills are combined, and the stored entry's `_id` and display
 * settings (`metadata`) are kept.
 */
export function mergeEntries(
  existing: Record<string, Json>,
  incoming: Record<string, Json>,
): Record<string, Json> {
  const merged: Record<string, Json> = { ...existing };
  for (const [key, value] of Object.entries(incoming)) {
    if (key === '_id') {
      continue;
    }
    if (key === 'metadata' && isRecord(existing.metadata) && isRecord(value)) {
      merged.metadata = { ...value, ...existing.metadata };
      continue;
    }
    merged[key] = mergeValue(existing[key], value, key);
  }
  return merged;
}
