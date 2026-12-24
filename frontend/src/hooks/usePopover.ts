import { type CSSProperties, type RefObject, useEffect, useLayoutEffect, useState } from 'react';

const MAX_HEIGHT = 288;
const VIEWPORT_MARGIN = 8;
/** The look of every popover; its place comes from `usePopover`. */
export const POPOVER_CLASS =
  'fixed z-[80] flex max-w-[min(28rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-lg border border-border-subtle bg-surface-panel text-xs shadow-xl';

interface PopoverOptions {
  open: boolean;
  onClose: () => void;
  triggerRef: RefObject<HTMLElement | null>;
  popoverRef: RefObject<HTMLElement | null>;
  /** At least this wide, when the trigger is narrower. */
  minWidth?: number;
  /** Opens upwards when there is less room than this below, and more above. */
  roomBelow?: number;
}

interface PopoverPlace {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

function placeNextTo(trigger: HTMLElement, minWidth: number, roomBelow: number): PopoverPlace {
  const rect = trigger.getBoundingClientRect();
  const below = window.innerHeight - rect.bottom - VIEWPORT_MARGIN;
  const above = rect.top - VIEWPORT_MARGIN;
  const openUp = below < roomBelow && above > below;
  const width = Math.max(rect.width, minWidth);
  return {
    left: Math.max(VIEWPORT_MARGIN, Math.min(rect.left, window.innerWidth - width - VIEWPORT_MARGIN)),
    width,
    ...(openUp ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
    maxHeight: Math.max(120, Math.min(MAX_HEIGHT, openUp ? above : below)),
  };
}

/**
 * Where a popover drawn at the end of the page belongs next to its trigger, while the page
 * scrolls and changes. Pressing the mouse anywhere else closes it.
 */
export function usePopover({
  open,
  onClose,
  triggerRef,
  popoverRef,
  minWidth = 0,
  roomBelow = 160,
}: PopoverOptions): CSSProperties {
  const [place, setPlace] = useState<PopoverPlace | null>(null);

  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    if (!open || !trigger) {
      return undefined;
    }
    const update = () => setPlace(placeNextTo(trigger, minWidth, roomBelow));
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    // The layout can settle after the window's own event, which moves and resizes the trigger.
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(trigger);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, triggerRef, minWidth, roomBelow]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open, onClose, triggerRef, popoverRef]);

  return place ?? { left: 0, maxHeight: MAX_HEIGHT };
}
