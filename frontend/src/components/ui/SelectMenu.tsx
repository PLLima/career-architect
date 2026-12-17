import { Check, ChevronDown } from 'lucide-react';
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  disabled?: boolean;
}

interface SelectMenuProps<T extends string> {
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  /** Lets a `<label htmlFor>` name the control. */
  id?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  disabled?: boolean;
  /** Trigger sizing/width classes, e.g. `h-8 w-full`. */
  className?: string;
  /** `field` matches form inputs; `toolbar` matches filter/toolbar chrome. */
  variant?: 'field' | 'toolbar';
  title?: string;
}

const VARIANT_CLASS = {
  field: 'bg-surface-base font-normal',
  toolbar: 'bg-surface-elevated font-medium',
} as const;

interface ListboxPosition {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

const TYPEAHEAD_RESET_MS = 600;
const LIST_MAX_HEIGHT = 288;
const VIEWPORT_MARGIN = 8;

function computePosition(trigger: HTMLElement): ListboxPosition {
  const rect = trigger.getBoundingClientRect();
  const below = window.innerHeight - rect.bottom - VIEWPORT_MARGIN;
  const above = rect.top - VIEWPORT_MARGIN;
  const openUp = below < 160 && above > below;
  return {
    left: rect.left,
    width: rect.width,
    ...(openUp
      ? { bottom: window.innerHeight - rect.top + 4 }
      : { top: rect.bottom + 4 }),
    maxHeight: Math.max(120, Math.min(LIST_MAX_HEIGHT, openUp ? above : below)),
  };
}

function nextEnabled<T extends string>(
  options: readonly SelectOption<T>[],
  from: number,
  step: 1 | -1,
): number {
  for (let index = from + step; index >= 0 && index < options.length; index += step) {
    if (!options[index].disabled) {
      return index;
    }
  }
  return from;
}

/**
 * Accessible single-select dropdown (WAI-ARIA combobox + listbox) drawn by the
 * app instead of the operating system, so options get the same pointer cursor,
 * colors and dark mode on WebKitGTK, WKWebView and WebView2. Supports mouse,
 * arrow keys, Home/End, Enter/Space, Escape and type-ahead.
 */
export function SelectMenu<T extends string>({
  value,
  options,
  onChange,
  id,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  disabled = false,
  className = 'h-8 w-full',
  variant = 'field',
  title,
}: SelectMenuProps<T>) {
  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const typeaheadRef = useRef({ text: '', at: 0 });
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [position, setPosition] = useState<ListboxPosition | null>(null);

  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const close = useCallback(() => {
    setOpen(false);
    setActiveIndex(-1);
  }, []);

  const openList = (index = selectedIndex) => {
    if (disabled || options.length === 0) {
      return;
    }
    setActiveIndex(index >= 0 ? index : nextEnabled(options, -1, 1));
    setOpen(true);
  };

  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) {
      return;
    }
    if (option.value !== value) {
      onChange(option.value);
    }
    close();
    triggerRef.current?.focus();
  };

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) {
      return undefined;
    }
    const update = () => {
      if (triggerRef.current) {
        setPosition(computePosition(triggerRef.current));
      }
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !listRef.current?.contains(target)) {
        close();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open, close]);

  useEffect(() => {
    if (open && activeIndex >= 0) {
      listRef.current
        ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
        ?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [open, activeIndex]);

  const typeahead = (key: string) => {
    const now = Date.now();
    const state = typeaheadRef.current;
    state.text = now - state.at > TYPEAHEAD_RESET_MS ? key : state.text + key;
    state.at = now;
    const query = state.text.toLowerCase();
    const start = open ? activeIndex : selectedIndex;
    const ordered = [...options.keys()].map((offset) => (start + 1 + offset) % options.length);
    const match = ordered.find(
      (index) => !options[index].disabled && options[index].label.toLowerCase().startsWith(query),
    );
    if (match === undefined) {
      return;
    }
    if (open) {
      setActiveIndex(match);
    } else if (options[match].value !== value) {
      onChange(options[match].value);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) {
      return;
    }
    const { key } = event;
    if (!open) {
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key === ' ') {
        event.preventDefault();
        openList();
      } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        typeahead(key);
      }
      return;
    }
    switch (key) {
      case 'ArrowDown':
        event.preventDefault();
        setActiveIndex((index) => nextEnabled(options, index, 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setActiveIndex((index) => nextEnabled(options, index, -1));
        break;
      case 'Home':
        event.preventDefault();
        setActiveIndex(nextEnabled(options, -1, 1));
        break;
      case 'End':
        event.preventDefault();
        setActiveIndex(nextEnabled(options, options.length, -1));
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        choose(activeIndex);
        break;
      case 'Escape':
        event.preventDefault();
        close();
        break;
      case 'Tab':
        close();
        break;
      default:
        if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          typeahead(key);
        }
    }
  };

  const optionId = (index: number) => `${listId}-option-${index}`;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        data-value={value}
        disabled={disabled}
        title={title}
        onClick={() => (open ? close() : openList())}
        onKeyDown={handleKeyDown}
        className={`inline-flex min-w-0 cursor-pointer select-none items-center justify-between gap-2 rounded-lg border px-2.5 text-left text-xs text-text-primary outline-none transition focus:border-accent disabled:cursor-not-allowed disabled:opacity-45 ${
          open ? 'border-accent' : 'border-border-subtle'
        } ${VARIANT_CLASS[variant]} ${className}`}
      >
        <span className="truncate">{selected?.label ?? ''}</span>
        <ChevronDown
          aria-hidden="true"
          className={`h-3.5 w-3.5 shrink-0 text-text-muted transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open &&
        createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            aria-labelledby={ariaLabel ? undefined : (ariaLabelledBy ?? id)}
            style={{
              position: 'fixed',
              left: position?.left ?? 0,
              top: position?.top,
              bottom: position?.bottom,
              minWidth: position?.width,
              maxHeight: position?.maxHeight ?? LIST_MAX_HEIGHT,
            }}
            className="z-[80] max-w-[min(28rem,calc(100vw-1rem))] overflow-y-auto rounded-lg border border-border-subtle bg-surface-panel p-1 text-xs shadow-xl"
          >
            {options.map((option, index) => {
              const isSelected = option.value === value;
              const isActive = index === activeIndex;
              return (
                <li
                  key={option.value}
                  id={optionId(index)}
                  data-index={index}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={option.disabled || undefined}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => !option.disabled && setActiveIndex(index)}
                  onClick={() => choose(index)}
                  className={`flex select-none items-center justify-between gap-3 rounded-md px-2.5 py-1.5 ${
                    option.disabled
                      ? 'cursor-not-allowed text-text-muted opacity-50'
                      : 'cursor-pointer text-text-primary'
                  } ${isActive ? 'bg-accent text-white' : ''} ${
                    isSelected && !isActive ? 'font-semibold text-accent' : ''
                  }`}
                >
                  <span className="truncate">{option.label}</span>
                  {isSelected && <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}
                </li>
              );
            })}
          </ul>,
          document.body,
        )}
    </>
  );
}
