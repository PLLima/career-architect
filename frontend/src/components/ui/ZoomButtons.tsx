import { ZoomIn, ZoomOut } from 'lucide-react';
import { type ZoomRange, zoomedBy } from '../../utils/zoom';

interface ZoomButtonsProps {
  zoom: number;
  range: ZoomRange;
  onZoom: (zoom: number) => void;
  disabled?: boolean;
  /** How the buttons look with an icon, and the one with the number. */
  iconClass: string;
  numberClass: string;
}

/** Zooms a PDF out and in, with a number between them that goes back to 100%. */
export function ZoomButtons({
  zoom,
  range,
  onZoom,
  disabled = false,
  iconClass,
  numberClass,
}: ZoomButtonsProps) {
  const percent = Math.round(zoom * 100);
  return (
    <>
      <button
        type="button"
        aria-label="Zoom out PDF"
        title="Zoom out"
        disabled={disabled || zoom <= range.min}
        onClick={() => onZoom(zoomedBy(zoom, -1, range))}
        className={`${iconClass} enabled:cursor-zoom-out`}
      >
        <ZoomOut className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        aria-label={`${percent}%, reset PDF zoom`}
        title="Reset zoom to 100%"
        disabled={disabled}
        onClick={() => onZoom(1)}
        className={numberClass}
      >
        {percent}%
      </button>
      <button
        type="button"
        aria-label="Zoom in PDF"
        title="Zoom in"
        disabled={disabled || zoom >= range.max}
        onClick={() => onZoom(zoomedBy(zoom, 1, range))}
        className={`${iconClass} enabled:cursor-zoom-in`}
      >
        <ZoomIn className="h-3.5 w-3.5" />
      </button>
    </>
  );
}
