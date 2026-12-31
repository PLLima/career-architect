import type { DigestLook, DigestSource } from '../../api/digestTypes';
import { countOf } from '../../utils/countOf';

/** Which lists the next look reads, in a sentence or two. */
export function describeNextLook(
  lists: readonly DigestSource[],
  { reads_all: readsAll, lists: planned, lists_on: listsOn }: DigestLook,
): string {
  const used = lists.filter((source) => source.is_on);
  const fitting = used.filter((source) => source.is_wanted).length;
  const all = countOf(used.length, 'list');
  if (used.length === 0) {
    return 'No list is in use, so a look cannot find anything.';
  }
  if (readsAll || fitting === used.length) {
    // The service plans fewer lists than there are when some of them have to wait.
    const waits =
      readsAll && planned < listsOn
        ? ' Some sites want long pauses, so their lists take turns.'
        : '';
    return `The next look reads ${used.length === 1 ? 'the one list' : `all ${all}`} in use.${waits}`;
  }
  return fitting === 0
    ? `None of the ${all} in use fits your countries and fields of work, so the next look only reads a few of them in turn.`
    : `Of the ${all} in use, ${fitting.toLocaleString('en-US')} ${fitting === 1 ? 'fits' : 'fit'} your countries and fields of work: the next look reads ${fitting === 1 ? 'it' : 'these'}, and a few of the others in turn.`;
}
