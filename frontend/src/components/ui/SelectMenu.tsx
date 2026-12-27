import { Check, ChevronDown } from 'lucide-react';
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { POPOVER_CLASS, usePopover } from '../../hooks/usePopover';
import { matchesSearch } from '../../utils/browse';
import type { Check as TextCheck } from '../../utils/contactChecks';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  /** Shown next to the label, and found by a search too. */
  detail?: string;
  /** Shown below the label in the list, and found by a search too. */
  description?: string;
  /** Other words a search finds it by. */
  keywords?: readonly string[];
  /** The language of the label, when it is not that of the app. */
  lang?: string;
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
  /** Lets a search add what the list does not have, once this finds nothing wrong with it. */
  checkNew?: TextCheck;
}

const VARIANT_CLASS = {
  field: 'bg-surface-base font-normal',
  toolbar: 'bg-surface-elevated font-medium',
} as const;

const TYPEAHEAD_RESET_MS = 600;
/** Room for a search field and the longer names of a long list. */
const SEARCHABLE_MIN_WIDTH = 280;
/** A longer value is the ID of a record, which is nothing anybody searches for. */
const LONGEST_CODE = 20;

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

/** The options that hold every word of `query`, those with a name that starts with it first. */
function searchOptions<T extends string>(
  options: readonly SelectOption<T>[],
  query: string,
): readonly SelectOption<T>[] {
  const text = query.trim();
  if (!text) {
    return options;
  }
  const isFirst = ({ label, keywords = [] }: SelectOption<T>) =>
    [label, ...keywords].some((name) => matchesSearch(name.slice(0, text.length), text));
  const found = options.filter(({ value, label, detail, description, keywords = [] }) => {
    const code = value.length <= LONGEST_CODE ? value : '';
    return matchesSearch([label, detail, description, code, ...keywords].join(' '), text);
  });
  return [...found.filter(isFirst), ...found.filter((option) => !isFirst(option))];
}

/** What a search offers: the options it finds, and the text itself where it can be added. */
function optionsFor<T extends string>(
  allOptions: readonly SelectOption<T>[],
  query: string,
  checkNew?: TextCheck,
): { options: readonly SelectOption<T>[]; refusal?: string } {
  const options = searchOptions(allOptions, query);
  const added = checkNew && query.trim() ? checkNew(query) : undefined;
  if (!added?.value || allOptions.some(({ value }) => value === added.value)) {
    return { options, refusal: added?.error };
  }
  return { options: [...options, { value: added.value as T, label: `Add “${added.value}”` }] };
}

/**
 * Accessible single-select dropdown (WAI-ARIA combobox + listbox) drawn by the
 * app instead of the operating system, so options get the same pointer cursor,
 * colors and dark mode on WebKitGTK, WKWebView and WebView2. Supports mouse,
 * arrow keys, Home/End, Enter/Space, Escape and type-ahead. With `searchLabel`,
 * typing narrows the options in a field above them instead, and `checkNew` offers to add
 * what is not there yet.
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
  checkNew,
}: SelectMenuProps<T>) {
  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const typeaheadRef = useRef({ text: '', at: 0 });
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);

  const { options, refusal } = useMemo(
    () => optionsFor(allOptions, query, checkNew),
    [allOptions, query, checkNew],
  );
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = allOptions.find((option) => option.value === value);

  const close = useCallback(() => {
    setOpen(false);
    setActiveIndex(-1);
    setQuery('');
  }, []);

  const search = (text: string) => {
    setQuery(text);
    setActiveIndex(nextEnabled(optionsFor(allOptions, text, checkNew).options, -1, 1));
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

  const { width, ...place } = usePopover({
    open,
    onClose: close,
    triggerRef,
    popoverRef,
    minWidth: searchLabel ? SEARCHABLE_MIN_WIDTH : 0,
  });

  useEffect(() => {
    if (open) {
      searchRef.current?.focus({ preventScroll: true });
    }
  }, [open]);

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
            <span className="min-w-0 flex-1">
              <span lang={option.lang} className="block truncate">
                {option.label}
              </span>
              {option.description && (
                <span
                  className={`block break-words text-[11px] font-normal ${isActive ? '' : 'text-text-muted'}`}
                >
                  {option.description}
                </span>
              )}
            </span>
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
        <span
          lang={selected?.lang}
          className={`truncate ${selected ? '' : 'text-text-muted'}`}
        >
          {shownValue}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`h-3.5 w-3.5 shrink-0 text-text-muted transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open &&
        createPortal(
          <div
            ref={popoverRef}
            data-open-list
            {...(searchLabel && { role: 'dialog', 'aria-label': ariaLabel })}
            style={{
              ...place,
              // Fixed while it is searched, so it does not jump as the options change.
              [searchLabel ? 'width' : 'minWidth']: width,
            }}
            className={POPOVER_CLASS}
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
                {refusal ?? 'No matches'}
              </p>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
