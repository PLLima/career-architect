import { MapPin } from 'lucide-react';
import { Fragment, useState } from 'react';
import { countOf } from '../../utils/countOf';
import { Fact } from '../ui/Fact';

/** So many places are always shown. */
const SHOWN = 3;

/** Where a job is; a long list of places is shown on request. */
export function JobPlaces({
  places,
  describedBy,
}: {
  places: readonly string[];
  describedBy: string;
}) {
  const [showsAll, setShowsAll] = useState(false);
  const hidden = places.length - SHOWN;
  if (places.length === 0) {
    return null;
  }
  const visible = showsAll ? places : places.slice(0, SHOWN);
  return (
    <>
      <Fact icon={MapPin}>
        {visible.map((place, index) => (
          <Fragment key={place}>
            {index > 0 && ' · '}
            <bdi>{place}</bdi>
          </Fragment>
        ))}
      </Fact>
      {hidden > 0 && (
        <button
          type="button"
          aria-expanded={showsAll}
          aria-describedby={describedBy}
          onClick={() => setShowsAll(!showsAll)}
          className="cursor-pointer underline decoration-border-subtle underline-offset-2 transition-colors hover:text-text-primary hover:decoration-current"
        >
          {showsAll ? 'Fewer places' : countOf(hidden, 'more place')}
        </button>
      )}
    </>
  );
}
