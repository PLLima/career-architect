import type { Application } from '../../api/applicationTypes';
import { SITUATION_LABELS, type Situation, situationOf } from '../../utils/applicationStatus';
import { CountTiles } from '../ui/CountTiles';

const DOT_CLASS: Record<Situation, string> = {
  mine: 'bg-amber-500',
  theirs: 'bg-sky-500',
  closed: 'bg-text-muted',
};
const SITUATIONS = Object.keys(SITUATION_LABELS) as Situation[];

interface SituationFilterProps {
  applications: readonly Application[];
  /** The situation that is shown, or "" for all of them. */
  value: string;
  onChange: (value: string) => void;
}

/** How many applications are in each situation; pressing one shows only those. */
export function SituationFilter({ applications, value, onChange }: SituationFilterProps) {
  const countOfSituation = (situation: Situation) =>
    applications.filter(({ status }) => situationOf(status) === situation).length;
  return (
    <CountTiles
      label="Show applications by situation"
      columnsClass="@xl:grid-cols-4"
      value={value}
      onChange={onChange}
      tiles={[
        { value: '', label: 'All applications', count: applications.length },
        ...SITUATIONS.map((situation) => ({
          value: situation,
          label: SITUATION_LABELS[situation],
          count: countOfSituation(situation),
          dotClass: DOT_CLASS[situation],
        })),
      ]}
    />
  );
}
