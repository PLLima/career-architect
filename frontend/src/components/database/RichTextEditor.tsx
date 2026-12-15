import { Bold, Italic } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  careerRichTextToHtml,
  domToCareerRichText,
  parseCareerRichText,
} from '../../utils/careerRichText';

interface FormattedCareerTextProps {
  text: string;
  className?: string;
}

/**
 * Render Career Database text with `*text*` as bold and `**text**` as italic.
 */
export function FormattedCareerText({
  text,
  className,
}: FormattedCareerTextProps) {
  const segments = parseCareerRichText(text);
  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.italic) {
          return (
            <em key={idx} className="italic">
              {seg.text}
            </em>
          );
        }
        if (seg.bold) {
          return (
            <strong key={idx} className="font-semibold text-text-primary">
              {seg.text}
            </strong>
          );
        }
        return <span key={idx}>{seg.text}</span>;
      })}
    </span>
  );
}

interface FloatingToolbarState {
  top: number;
  left: number;
}

interface RichTextEditorProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  multiline?: boolean;
  disabled?: boolean;
  minHeightClass?: string;
}

function placeCaretAfterNode(node: Node): void {
  const sel = window.getSelection();
  if (!sel) {
    return;
  }
  const range = document.createRange();
  range.setStartAfter(node);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

function tryAutoFormatInlineDelimiters(container: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || sel.rangeCount === 0) {
    return false;
  }
  const range = sel.getRangeAt(0);
  if (
    range.startContainer.nodeType !== Node.TEXT_NODE ||
    !container.contains(range.startContainer)
  ) {
    return false;
  }
  const textNode = range.startContainer as Text;
  const full = textNode.data;
  const offset = range.startOffset;
  const before = full.slice(0, offset);
  const after = full.slice(offset);

  // Check `**italic**` first so double asterisks do not match single `*bold*`.
  const italicMatch = /\*\*([^*\n]+)\*\*$/.exec(before);
  if (italicMatch) {
    const startIdx = italicMatch.index;
    const content = italicMatch[1];
    const prefix = before.slice(0, startIdx);
    const parent = textNode.parentNode;
    if (!parent) {
      return false;
    }
    const em = document.createElement('em');
    em.textContent = content;
    const tail = document.createTextNode(after || '\u200B');
    if (prefix) {
      parent.insertBefore(document.createTextNode(prefix), textNode);
    }
    parent.insertBefore(em, textNode);
    parent.insertBefore(tail, textNode);
    parent.removeChild(textNode);
    const nextRange = document.createRange();
    nextRange.setStart(tail, after ? 0 : 1);
    nextRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nextRange);
    return true;
  }

  // Match single `*bold*` when NOT immediately preceded by another `*`.
  const boldMatch = /(^|[^*])\*([^*\n]+)\*$/.exec(before);
  if (boldMatch) {
    const leadChar = boldMatch[1];
    const content = boldMatch[2];
    const startIdx = boldMatch.index + leadChar.length;
    const prefix = before.slice(0, startIdx);
    const parent = textNode.parentNode;
    if (!parent) {
      return false;
    }
    const strong = document.createElement('strong');
    strong.textContent = content;
    const tail = document.createTextNode(after || '\u200B');
    if (prefix) {
      parent.insertBefore(document.createTextNode(prefix), textNode);
    }
    parent.insertBefore(strong, textNode);
    parent.insertBefore(tail, textNode);
    parent.removeChild(textNode);
    const nextRange = document.createRange();
    nextRange.setStart(tail, after ? 0 : 1);
    nextRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nextRange);
    return true;
  }

  return false;
}

function toggleInlineTagOnSelection(
  container: HTMLElement,
  tagName: 'strong' | 'em',
): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
    return false;
  }
  const range = sel.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) {
    return false;
  }
  const ancestorEl =
    range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? (range.commonAncestorContainer as HTMLElement)
      : range.commonAncestorContainer.parentElement;
  const existingTag = ancestorEl?.closest(tagName);
  if (existingTag && container.contains(existingTag)) {
    const plain = document.createTextNode(existingTag.textContent ?? '');
    existingTag.parentNode?.replaceChild(plain, existingTag);
    placeCaretAfterNode(plain);
    return true;
  }
  const selectedText = range.toString();
  if (!selectedText.trim()) {
    return false;
  }
  const wrapper = document.createElement(tagName);
  wrapper.textContent = selectedText;
  range.deleteContents();
  range.insertNode(wrapper);
  placeCaretAfterNode(wrapper);
  return true;
}

/**
 * Lightweight WYSIWYG rich-text input backed by Career Architect notation
 * (`*text*` = bold, `**text**` = italic). Supports auto-formatting as you type
 * plus a floating selection toolbar above highlighted text.
 */
export function RichTextEditor({
  id,
  ariaLabel,
  value,
  onChange,
  placeholder,
  multiline = true,
  disabled = false,
  minHeightClass = 'min-h-[64px]',
}: RichTextEditorProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastSerializedRef = useRef<string>(value);
  const [toolbar, setToolbar] = useState<FloatingToolbarState | null>(null);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) {
      return;
    }
    const cleanValue = value.replace(/\u200B/g, '');
    if (el.innerHTML === '' && cleanValue === '') {
      lastSerializedRef.current = '';
      return;
    }
    if (cleanValue !== lastSerializedRef.current || el.innerHTML === '') {
      el.innerHTML = careerRichTextToHtml(cleanValue);
      lastSerializedRef.current = cleanValue;
    }
  }, [value]);

  const syncFromDom = useCallback(() => {
    const el = editorRef.current;
    if (!el) {
      return;
    }
    const serialized = domToCareerRichText(el).replace(/\u200B/g, '');
    lastSerializedRef.current = serialized;
    onChange(serialized);
  }, [onChange]);

  const updateToolbarPosition = useCallback(() => {
    if (disabled) {
      setToolbar(null);
      return;
    }
    const el = editorRef.current;
    const wrapper = wrapperRef.current;
    const sel = window.getSelection();
    if (
      !el ||
      !wrapper ||
      !sel ||
      sel.rangeCount === 0 ||
      sel.isCollapsed ||
      !sel.toString().trim()
    ) {
      setToolbar(null);
      return;
    }
    const range = sel.getRangeAt(0);
    if (!el.contains(range.commonAncestorContainer)) {
      setToolbar(null);
      return;
    }
    const wrapRect = wrapper.getBoundingClientRect();
    const selRect = range.getBoundingClientRect();
    const top = Math.max(0, selRect.top - wrapRect.top);
    const left = Math.max(
      16,
      selRect.left - wrapRect.left + selRect.width / 2,
    );
    setToolbar({ top, left });
  }, [disabled]);

  const applyFormat = (tag: 'strong' | 'em') => {
    const el = editorRef.current;
    if (!el || disabled) {
      return;
    }
    if (toggleInlineTagOnSelection(el, tag)) {
      syncFromDom();
      setToolbar(null);
    }
  };

  const handleInput = () => {
    const el = editorRef.current;
    if (!el) {
      return;
    }
    tryAutoFormatInlineDelimiters(el);
    syncFromDom();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      applyFormat('strong');
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      applyFormat('em');
      return;
    }
    if (!multiline && e.key === 'Enter') {
      e.preventDefault();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const plain = e.clipboardData.getData('text/plain');
    if (!plain) {
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) {
      return;
    }
    const range = sel.getRangeAt(0);
    range.deleteContents();
    const node = document.createTextNode(plain);
    range.insertNode(node);
    placeCaretAfterNode(node);
    syncFromDom();
  };

  const isEmpty = !value.trim();

  return (
    <div ref={wrapperRef} className="relative">
      {toolbar && (
        <div
          role="toolbar"
          aria-label="Text formatting toolbar"
          data-testid="rich-selection-toolbar"
          style={{
            top: `${toolbar.top}px`,
            left: `${toolbar.left}px`,
          }}
          className="absolute z-30 flex -translate-x-1/2 -translate-y-full items-center gap-0.5 rounded-lg border border-border-subtle bg-surface-panel p-1 shadow-lg"
        >
          <button
            type="button"
            aria-label="Format bold"
            title="Bold (*text*)"
            onMouseDown={(e) => {
              e.preventDefault();
              applyFormat('strong');
            }}
            className="inline-flex h-6 w-6 items-center justify-center rounded text-text-primary hover:bg-accent hover:text-white"
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Format italic"
            title="Italic (**text**)"
            onMouseDown={(e) => {
              e.preventDefault();
              applyFormat('em');
            }}
            className="inline-flex h-6 w-6 items-center justify-center rounded text-text-primary hover:bg-accent hover:text-white"
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {isEmpty && placeholder && (
        <span className="pointer-events-none absolute top-1.5 left-2.5 text-xs text-text-muted/70">
          {placeholder}
        </span>
      )}
      <div
        ref={editorRef}
        id={id}
        role="textbox"
        aria-label={ariaLabel}
        aria-multiline={multiline}
        contentEditable={!disabled}
        suppressContentEditableWarning
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onMouseUp={updateToolbarPosition}
        onKeyUp={updateToolbarPosition}
        onBlur={() => setToolbar(null)}
        className={`w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-xs leading-relaxed text-text-primary outline-none transition focus:border-accent ${
          disabled ? 'cursor-default opacity-75' : 'cursor-text'
        } ${multiline ? minHeightClass : 'min-h-[32px]'} [&_strong]:font-semibold [&_em]:italic`}
      />
    </div>
  );
}
