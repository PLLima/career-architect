const STEP = 0.15;

export interface ZoomRange {
  min: number;
  max: number;
}

/** The zoom after some steps in, or out when there are less than none, inside its range. */
export const zoomedBy = (zoom: number, steps: number, { min, max }: ZoomRange): number =>
  Math.min(max, Math.max(min, Number((zoom + steps * STEP).toFixed(2))));
