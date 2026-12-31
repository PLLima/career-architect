import { TONES, type Tone } from './tones';

export interface CountTile<T extends string> {
  value: T;
  label: string;
  count: number;
  /** The color next to the label, for a tile whose entries have it too. */
  tone?: Tone;
}

interface CountTilesProps<T extends string> {
  /** Spoken name of the group. */
  label: string;
  /** The first one stands for the whole list. */
  tiles: readonly CountTile<T>[];
  value: T;
  onChange: (value: T) => void;
  columnsClass: string;
}

/** The main parts of a list with how many entries each has; pressing one shows only those. */
export function CountTiles<T extends string>({
  label: groupLabel,
  tiles,
  value,
  onChange,
  columnsClass,
}: CountTilesProps<T>) {
  return (
    <div className="@container">
      <div
        role="group"
        aria-label={groupLabel}
        className={`grid grid-cols-2 gap-2 ${columnsClass}`}
      >
        {tiles.map((tile) => {
          const isShown = value === tile.value;
          return (
            <button
              key={tile.value}
              type="button"
              aria-pressed={isShown}
              onClick={() => onChange(isShown ? tiles[0].value : tile.value)}
              className={`flex min-w-0 cursor-pointer flex-col items-start gap-0.5 rounded-xl border px-3 py-2 text-left transition ${
                isShown
                  ? 'border-accent bg-accent/10'
                  : 'border-border-subtle bg-surface-panel hover:border-accent/50'
              }`}
            >
              <span className="text-lg font-semibold leading-tight tabular-nums text-text-primary">
                {tile.count.toLocaleString('en-US')}
              </span>
              <span className="flex items-center gap-1.5 text-[11px] leading-tight text-text-secondary">
                {tile.tone && (
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-full ${TONES[tile.tone].dot}`}
                  />
                )}
                {tile.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
