import { Check, ChevronDown } from 'lucide-react';
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { matchesSearch } from '../../utils/browse';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  /** Shown next to the label, and found by a search too. */
  detail?: string;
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
  /** Shown while nothing is chosen. */
  placeholder?: string;
  /** Names a search field above the options, for long lists. */
  searchLabel?: string;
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
/** Room for a search field and the longer names of a long list. */
const SEARCHABLE_MIN_WIDTH = 280;

function computePosition(trigger: HTMLElement, minWidth: number): ListboxPosition {
  const rect = trigger.getBoundingClientRect();
  const below = window.innerHeight - rect.bottom - VIEWPORT_MARGIN;
  const above = rect.top - VIEWPORT_MARGIN;
  const openUp = below < 160 && above > below;
  const width = Math.max(rect.width, minWidth);
  return {
    left: Math.max(VIEWPORT_MARGIN, Math.min(rect.left, window.innerWidth - width - VIEWPORT_MARGIN)),
    width,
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

/** The options that hold every word of `query`, those that start with it first. */
function searchOptions<T extends string>(
  options: readonly SelectOption<T>[],
  query: string,
): readonly SelectOption<T>[] {
  const text = query.trim();
  if (!text) {
    return options;
  }
  const isFirst = ({ label }: SelectOption<T>) => matchesSearch(label.slice(0, text.length), text);
  const found = options.filter(({ value, label, detail }) =>
    matchesSearch(`${label} ${detail ?? ''} ${value}`, text),
  );
  return [...found.filter(isFirst), ...found.filter((option) => !isFirst(option))];
}

/**
 * Accessible single-select dropdown (WAI-ARIA combobox + listbox) drawn by the
 * app instead of the operating system, so options get the same pointer cursor,
 * colors and dark mode on WebKitGTK, WKWebView and WebView2. Supports mouse,
 * arrow keys, Home/End, Enter/Space, Escape and type-ahead. With `searchLabel`,
 * typing narrows the options in a field above them instead.
 */
export function SelectMenu<T extends string>({
  value,
  options: allOptions,
  onChange,
  id,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  disabled = false,
  className = 'h-8 w-full',
  variant = 'field',
  title,
  placeholder = '',
  searchLabel,
}: SelectMenuProps<T>) {
  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const typeaheadRef = useRef({ text: '', at: 0 });
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [position, setPosition] = useState<ListboxPosition | null>(null);

  const options = useMemo(() => searchOptions(allOptions, query), [allOptions, query]);
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = allOptions.find((option) => option.value === value);

  const close = useCallback(() => {
    setOpen(false);
    setActiveIndex(-1);
    setQuery('');
  }, []);

  const search = (text: string) => {
    setQuery(text);
    setActiveIndex(nextEnabled(searchOptions(allOptions, text), -1, 1));
  };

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
        setPosition(computePosition(triggerRef.current, searchLabel ? SEARCHABLE_MIN_WIDTH : 0));
      }
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    // The layout can settle after the window's own event, which moves and resizes the trigger.
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(triggerRef.current);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, searchLabel]);

  useEffect(() => {
    if (open) {
      searchRef.current?.focus({ preventScroll: true });
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        close();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open, close]);

  useEffect(() => {
    if (open && activeIndex >= 0) {
      popoverRef.current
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

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (disabled) {
      return;
    }
    const { key } = event;
    const isText = key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (open && searchLabel && (isText || key === 'Home' || key === 'End')) {
      return;
    }
    if (!open) {
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key === ' ') {
        event.preventDefault();
        openList();
      } else if (isText && searchLabel) {
        event.preventDefault();
        setOpen(true);
        search(key);
      } else if (isText) {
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
        triggerRef.current?.focus();
        break;
      case 'Tab':
        // The next field is the one after the trigger, not after the open list.
        triggerRef.current?.focus();
        close();
        break;
      default:
        if (isText) {
          typeahead(key);
        }
    }
  };

  const optionId = (index: number) => `${listId}-option-${index}`;
  const activeOption = open && activeIndex >= 0 ? optionId(activeIndex) : undefined;
  const shownValue = selected
    ? `${selected.label}${selected.detail ? ` (${selected.detail})` : ''}`
    : placeholder;

  const list = (
    <ul
      id={listId}
      role="listbox"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabel ? undefined : (ariaLabelledBy ?? id)}
      className="min-h-0 flex-1 overflow-y-auto p-1"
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
            className={`flex select-none items-center gap-3 rounded-md px-2.5 py-1.5 ${
              option.disabled
                ? 'cursor-not-allowed text-text-muted opacity-50'
                : 'cursor-pointer text-text-primary'
            } ${isActive ? 'bg-accent text-white' : ''} ${
              isSelected && !isActive ? 'font-semibold text-accent' : ''
            }`}
          >
            <span className="min-w-0 flex-1 truncate">{option.label}</span>
            {option.detail && (
              <span className={`shrink-0 tabular-nums ${isActive ? '' : 'text-text-muted'}`}>
                {option.detail}
              </span>
            )}
            {isSelected && <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}
          </li>
        );
      })}
    </ul>
  );

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        {...(searchLabel
          ? { 'aria-haspopup': 'dialog', 'aria-label': `${ariaLabel}: ${shownValue}` }
          : {
              role: 'combobox',
              'aria-haspopup': 'listbox',
              'aria-controls': open ? listId : undefined,
              'aria-activedescendant': activeOption,
              'aria-label': ariaLabel,
            })}
        aria-expanded={open}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        data-value={value}
        disabled={disabled}
        title={title}
        onClick={() => (open ? close() : openList())}
        onKeyDown={handleKeyDown}
        className={`inline-flex min-w-0 cursor-pointer select-none items-center justify-between gap-2 rounded-lg border px-2.5 text-left text-xs text-text-primary outline-none transition [--color-border-subtle:var(--border-control)] focus:border-accent disabled:cursor-not-allowed disabled:opacity-45 ${
          open ? 'border-accent' : 'border-border-subtle'
        } ${VARIANT_CLASS[variant]} ${className}`}
      >
        <span className={`truncate ${selected ? '' : 'text-text-muted'}`}>{shownValue}</span>
        <ChevronDown
          aria-hidden="true"
          className={`h-3.5 w-3.5 shrink-0 text-text-muted transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open &&
        createPortal(
          <div
            ref={popoverRef}
            {...(searchLabel && { role: 'dialog', 'aria-label': ariaLabel })}
            style={{
              position: 'fixed',
              left: position?.left ?? 0,
              top: position?.top,
              bottom: position?.bottom,
              // Fixed while it is searched, so it does not jump as the options change.
              [searchLabel ? 'width' : 'minWidth']: position?.width,
              maxHeight: position?.maxHeight ?? LIST_MAX_HEIGHT,
            }}
            className="z-[80] flex max-w-[min(28rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-lg border border-border-subtle bg-surface-panel text-xs shadow-xl"
          >
            {searchLabel && (
              <input
                ref={searchRef}
                type="text"
                role="combobox"
                aria-label={searchLabel}
                aria-autocomplete="list"
                aria-expanded={options.length > 0}
                aria-controls={options.length > 0 ? listId : undefined}
                aria-activedescendant={activeOption}
                autoComplete="off"
                spellCheck={false}
                placeholder={searchLabel}
                value={query}
                onChange={(event) => search(event.target.value)}
                onKeyDown={handleKeyDown}
                className="h-9 w-full shrink-0 border-b border-border-subtle bg-surface-base px-3 text-text-primary -outline-offset-2! placeholder:text-text-muted"
              />
            )}
            {options.length > 0 ? (
              list
            ) : (
              <p role="status" className="px-3 py-2 text-text-muted">
                No matches
              </p>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
