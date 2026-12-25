import { Bold, Italic } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  autoFormatRunsAtCaret,
  clearRunFormatInRange,
  domToRichRuns,
  getSelectionFormat,
  parseCareerRichText,
  serializeRichRuns,
  toRichRuns,
  toggleRunFormat,
  type RichRun,
} from '../../utils/careerRichText';
import {
  EditHistory,
  type EditKind,
  type EditSnapshot,
  classifyInputType,
  getHistoryShortcut,
} from '../../utils/editHistory';
import {
  readClipboardRuns,
  sliceRichRuns,
  writeClipboardRuns,
} from '../../utils/richClipboard';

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
  activeFormat: 'bold' | 'italic' | 'none';
}

interface RichTextEditorProps {
  id?: string;
  ariaLabel?: string;
  /** Language of the text, for screen readers and spell-checkers. */
  lang?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  multiline?: boolean;
  disabled?: boolean;
  minHeightClass?: string;
}

function measurePlainOffset(
  container: HTMLElement,
  targetNode: Node,
  targetOffset: number,
): number {
  let total = 0;
  let found = false;

  const walk = (node: Node): void => {
    if (found) {
      return;
    }
    if (node === targetNode) {
      if (node.nodeType === Node.TEXT_NODE) {
        const prefix = (node.textContent ?? '')
          .slice(0, targetOffset)
          .replace(/\u200B/g, '');
        total += prefix.length;
      } else {
        const children = Array.from(node.childNodes).slice(0, targetOffset);
        for (const child of children) {
          walk(child);
        }
      }
      found = true;
      return;
    }
    if (node.nodeType === Node.TEXT_NODE) {
      total += (node.textContent ?? '').replace(/\u200B/g, '').length;
      return;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const tag = (node as HTMLElement).tagName.toLowerCase();
      if (tag === 'br') {
        total += 1;
        return;
      }
      if ((tag === 'div' || tag === 'p') && total > 0) {
        total += 1;
      }
      for (const child of Array.from(node.childNodes)) {
        walk(child);
        if (found) {
          return;
        }
      }
    }
  };

  walk(container);
  return total;
}

function getDomSelectionOffsets(
  container: HTMLElement,
): { start: number; end: number } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) {
    return null;
  }
  const range = sel.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) {
    return null;
  }
  const start = measurePlainOffset(
    container,
    range.startContainer,
    range.startOffset,
  );
  const end = range.collapsed
    ? start
    : measurePlainOffset(container, range.endContainer, range.endOffset);
  return start <= end ? { start, end } : { start: end, end: start };
}

function resolveDomPoint(
  container: HTMLElement,
  plainOffset: number,
  preferAfterStyled = false,
): { node: Node; offset: number } {
  let remaining = Math.max(0, plainOffset);
  let lastText: Text | null = null;

  const walk = (node: Node): { node: Node; offset: number } | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      const textNode = node as Text;
      const raw = textNode.data;
      const cleanLen = raw.replace(/\u200B/g, '').length;
      if (cleanLen === 0 && raw.includes('\u200B')) {
        if (remaining === 0 && preferAfterStyled) {
          return { node: textNode, offset: raw.length };
        }
        lastText = textNode;
        return null;
      }
      if (
        remaining < cleanLen ||
        (remaining === cleanLen && !preferAfterStyled)
      ) {
        let seen = 0;
        for (let i = 0; i < raw.length; i += 1) {
          if (seen === remaining) {
            return { node: textNode, offset: i };
          }
          if (raw[i] !== '\u200B') {
            seen += 1;
          }
        }
        return { node: textNode, offset: raw.length };
      }
      remaining -= cleanLen;
      lastText = textNode;
      return null;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const tag = (node as HTMLElement).tagName.toLowerCase();
      if (tag === 'br') {
        if (remaining === 0) {
          const idx = Array.from(node.parentNode?.childNodes ?? []).indexOf(
            node as ChildNode,
          );
          return {
            node: node.parentNode ?? container,
            offset: Math.max(0, idx),
          };
        }
        remaining -= 1;
        return null;
      }
      for (const child of Array.from(node.childNodes)) {
        const hit = walk(child);
        if (hit) {
          return hit;
        }
      }
    }
    return null;
  };

  const hit = walk(container);
  if (hit) {
    return hit;
  }
  if (lastText) {
    return { node: lastText, offset: (lastText as Text).data.length };
  }
  return { node: container, offset: container.childNodes.length };
}

function setDomSelectionOffsets(
  container: HTMLElement,
  start: number,
  end: number,
  preferAfterStyled = false,
): void {
  const sel = window.getSelection();
  if (!sel) {
    return;
  }
  const startPt = resolveDomPoint(container, start, preferAfterStyled);
  const endPt =
    end === start
      ? startPt
      : resolveDomPoint(container, end, false);
  const range = document.createRange();
  range.setStart(startPt.node, startPt.offset);
  range.setEnd(endPt.node, endPt.offset);
  sel.removeAllRanges();
  sel.addRange(range);
}

/**
 * Render canonical flat runs into `container`. Appends a plain `\u200B` text
 * sentinel after styled runs when requested so WebKitGTK keeps subsequent
 * typing strictly outside `<strong>` / `<em>`.
 */
function renderRunsToDom(
  container: HTMLElement,
  runs: RichRun[],
  includeExitSentinels = false,
): void {
  container.innerHTML = '';
  for (const run of runs) {
    const lines = run.text.split('\n');
    lines.forEach((line, idx) => {
      if (idx > 0) {
        container.appendChild(document.createElement('br'));
      }
      if (!line) {
        return;
      }
      if (run.style === 'bold') {
        const strong = document.createElement('strong');
        strong.textContent = line;
        container.appendChild(strong);
        if (includeExitSentinels) {
          container.appendChild(document.createTextNode('\u200B'));
        }
      } else if (run.style === 'italic') {
        const em = document.createElement('em');
        em.textContent = line;
        container.appendChild(em);
        if (includeExitSentinels) {
          container.appendChild(document.createTextNode('\u200B'));
        }
      } else {
        container.appendChild(document.createTextNode(line));
      }
    });
  }
}

function hasNestedFormatTags(container: HTMLElement): boolean {
  return Boolean(
    container.querySelector('strong em, em strong, strong strong, em em, b, i'),
  );
}

function plainLength(runs: RichRun[]): number {
  return runs.reduce((sum, run) => sum + run.text.length, 0);
}

interface PendingEdit {
  snapshot: EditSnapshot;
  kind: EditKind;
  breakGroup: boolean;
}

/**
 * Lightweight WYSIWYG rich-text input backed by Career Architect notation
 * (`*text*` = bold, `**text**` = italic). Uses a flat mutually-exclusive run
 * model (`plain | bold | italic`, never bold+italic) with live delimiter
 * auto-formatting, WebKitGTK boundary isolation, an active-state floating
 * selection toolbar, formatting-preserving copy/cut/paste (see
 * `utils/richClipboard`), and its own undo/redo history (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z,
 * Ctrl+Y, and native `historyUndo` / `historyRedo` from OS Edit menus), because
 * DOM rewrites on every formatting pass invalidate the browser's native stack.
 */
export function RichTextEditor({
  id,
  ariaLabel,
  lang,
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
  const plainExitOffsetRef = useRef<number | null>(null);
  const historyRef = useRef<EditHistory>(new EditHistory());
  const pendingEditRef = useRef<PendingEdit | null>(null);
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
      renderRunsToDom(el, toRichRuns(cleanValue), false);
      lastSerializedRef.current = cleanValue;
      plainExitOffsetRef.current = null;
      // An external value (locale switch, reset, reload) starts a fresh history.
      historyRef.current.reset();
      pendingEditRef.current = null;
    }
  }, [value]);

  const captureSnapshot = useCallback((el: HTMLElement): EditSnapshot => {
    const value = lastSerializedRef.current;
    const offsets = getDomSelectionOffsets(el);
    const fallback = plainLength(toRichRuns(value));
    return {
      value,
      selectionStart: offsets?.start ?? fallback,
      selectionEnd: offsets?.end ?? fallback,
    };
  }, []);

  const recordEdit = useCallback(
    (before: EditSnapshot, nextValue: string, kind: EditKind, breakGroup = false) => {
      if (nextValue !== before.value) {
        historyRef.current.record(before, kind, Date.now(), breakGroup);
      }
    },
    [],
  );

  const performHistory = useCallback(
    (direction: 'undo' | 'redo') => {
      const el = editorRef.current;
      if (!el || disabled) {
        return;
      }
      const current = captureSnapshot(el);
      const target =
        direction === 'undo'
          ? historyRef.current.undo(current)
          : historyRef.current.redo(current);
      if (!target) {
        return;
      }
      const runs = toRichRuns(target.value);
      const total = plainLength(runs);
      renderRunsToDom(el, runs, false);
      setDomSelectionOffsets(
        el,
        Math.min(target.selectionStart, total),
        Math.min(target.selectionEnd, total),
        false,
      );
      plainExitOffsetRef.current = null;
      pendingEditRef.current = null;
      lastSerializedRef.current = target.value;
      onChange(target.value);
      setToolbar(null);
    },
    [captureSnapshot, disabled, onChange],
  );

  useEffect(() => {
    const el = editorRef.current;
    if (!el) {
      return undefined;
    }
    const handleBeforeInput = (event: InputEvent) => {
      if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
        event.preventDefault();
        performHistory(event.inputType === 'historyUndo' ? 'undo' : 'redo');
        return;
      }
      const { kind, breakGroup } = classifyInputType(event.inputType, event.data);
      pendingEditRef.current = { snapshot: captureSnapshot(el), kind, breakGroup };
    };
    el.addEventListener('beforeinput', handleBeforeInput);
    return () => el.removeEventListener('beforeinput', handleBeforeInput);
  }, [captureSnapshot, performHistory]);

  const emitRuns = useCallback(
    (runs: RichRun[]) => {
      const serialized = serializeRichRuns(runs);
      lastSerializedRef.current = serialized;
      onChange(serialized);
    },
    [onChange],
  );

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
    const offsets = getDomSelectionOffsets(el);
    if (!offsets || offsets.end <= offsets.start) {
      setToolbar(null);
      return;
    }
    const runs = domToRichRuns(el);
    const activeFormat = getSelectionFormat(runs, offsets.start, offsets.end);
    const range = sel.getRangeAt(0);
    const wrapRect = wrapper.getBoundingClientRect();
    const selRect = range.getBoundingClientRect();
    const top = Math.max(0, selRect.top - wrapRect.top);
    const left = Math.max(
      16,
      selRect.left - wrapRect.left + selRect.width / 2,
    );
    setToolbar({ top, left, activeFormat });
  }, [disabled]);

  const applyFormat = (target: 'bold' | 'italic') => {
    const el = editorRef.current;
    if (!el || disabled) {
      return;
    }
    const offsets = getDomSelectionOffsets(el);
    if (!offsets) {
      return;
    }
    if (offsets.end <= offsets.start) {
      // Collapsed caret shortcut: break out of bold/italic so subsequent typing is plain.
      plainExitOffsetRef.current = offsets.start;
      const runs = domToRichRuns(el);
      renderRunsToDom(el, runs, true);
      setDomSelectionOffsets(el, offsets.start, offsets.start, true);
      return;
    }

    const currentRuns = domToRichRuns(el);
    const nextRuns = toggleRunFormat(
      currentRuns,
      offsets.start,
      offsets.end,
      target,
    );
    recordEdit(
      {
        value: lastSerializedRef.current,
        selectionStart: offsets.start,
        selectionEnd: offsets.end,
      },
      serializeRichRuns(nextRuns),
      'format',
      true,
    );
    renderRunsToDom(el, nextRuns, true);
    setDomSelectionOffsets(el, offsets.start, offsets.end, false);
    plainExitOffsetRef.current = null;
    emitRuns(nextRuns);
    updateToolbarPosition();
  };

  const handleInput = () => {
    const el = editorRef.current;
    if (!el) {
      return;
    }
    const pending = pendingEditRef.current;
    pendingEditRef.current = null;
    const before: EditSnapshot = pending?.snapshot ?? {
      value: lastSerializedRef.current,
      selectionStart: plainLength(toRichRuns(lastSerializedRef.current)),
      selectionEnd: plainLength(toRichRuns(lastSerializedRef.current)),
    };
    const offsets = getDomSelectionOffsets(el);
    let runs = domToRichRuns(el);
    let caret = offsets?.end ?? runs.reduce((acc, r) => acc + r.text.length, 0);
    let needsDomRewrite = hasNestedFormatTags(el);

    // If WebKitGTK pulled typed characters back into an adjacent <strong>/<em>
    // after auto-format or collapsed breakout, force those newly typed characters plain.
    if (
      plainExitOffsetRef.current !== null &&
      caret > plainExitOffsetRef.current
    ) {
      const splitAt = plainExitOffsetRef.current;
      runs = clearRunFormatInRange(runs, splitAt, caret);
      plainExitOffsetRef.current = null;
      needsDomRewrite = true;
    } else if (
      plainExitOffsetRef.current !== null &&
      caret < plainExitOffsetRef.current
    ) {
      plainExitOffsetRef.current = null;
    }

    const auto = autoFormatRunsAtCaret(runs, caret);
    if (auto.changed) {
      runs = auto.runs;
      caret = auto.caret;
      plainExitOffsetRef.current = caret;
      needsDomRewrite = true;
    }

    if (needsDomRewrite) {
      renderRunsToDom(el, runs, true);
      setDomSelectionOffsets(el, caret, caret, true);
    }

    recordEdit(
      before,
      serializeRichRuns(runs),
      pending?.kind ?? 'other',
      (pending?.breakGroup ?? true) || auto.changed,
    );
    emitRuns(runs);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) {
      return;
    }
    const historyCommand = getHistoryShortcut(e);
    if (historyCommand) {
      e.preventDefault();
      performHistory(historyCommand);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      applyFormat('bold');
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      applyFormat('italic');
      return;
    }
    if (!multiline && e.key === 'Enter') {
      e.preventDefault();
    }
  };

  /**
   * Replace plain-text range `[start, end)` with `inserted` runs, keeping the
   * formatting around it, and record one undo step of `kind`.
   */
  const replaceRange = (
    el: HTMLElement,
    start: number,
    end: number,
    inserted: RichRun[],
    kind: EditKind,
  ) => {
    const currentRuns = domToRichRuns(el);
    const total = plainLength(currentRuns);
    // Round-trip through notation so the editor shows exactly what is stored.
    const nextValue = serializeRichRuns([
      ...sliceRichRuns(currentRuns, 0, start),
      ...inserted,
      ...sliceRichRuns(currentRuns, end, total),
    ]);
    const nextRuns = toRichRuns(nextValue);
    const nextCaret = Math.min(start + plainLength(inserted), plainLength(nextRuns));
    recordEdit(
      { value: lastSerializedRef.current, selectionStart: start, selectionEnd: end },
      nextValue,
      kind,
      true,
    );
    pendingEditRef.current = null;
    renderRunsToDom(el, nextRuns, false);
    setDomSelectionOffsets(el, nextCaret, nextCaret, false);
    plainExitOffsetRef.current = null;
    emitRuns(nextRuns);
    setToolbar(null);
  };

  const handleCopyOrCut = (e: React.ClipboardEvent<HTMLDivElement>, cut: boolean) => {
    const el = editorRef.current;
    const offsets = el ? getDomSelectionOffsets(el) : null;
    if (!el || !offsets || offsets.end <= offsets.start) {
      return;
    }
    e.preventDefault();
    const selected = sliceRichRuns(domToRichRuns(el), offsets.start, offsets.end);
    writeClipboardRuns(e.clipboardData, selected);
    if (cut && !disabled) {
      replaceRange(el, offsets.start, offsets.end, [], 'cut');
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = editorRef.current;
    const offsets = el ? getDomSelectionOffsets(el) : null;
    if (!el || !offsets || disabled) {
      return;
    }
    let pasted = readClipboardRuns(e.clipboardData);
    if (!multiline) {
      pasted = pasted.map((run) => ({ ...run, text: run.text.replace(/\n+/g, ' ') }));
    }
    if (plainLength(pasted) === 0) {
      return;
    }
    replaceRange(el, offsets.start, offsets.end, pasted, 'paste');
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
            tabIndex={-1}
            aria-label="Format bold"
            aria-pressed={toolbar.activeFormat === 'bold'}
            title="Bold (*text*) • Ctrl+B"
            onMouseDown={(e) => {
              e.preventDefault();
              applyFormat('bold');
            }}
            className={`inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition ${
              toolbar.activeFormat === 'bold'
                ? 'bg-accent text-white'
                : 'text-text-primary hover:bg-surface-elevated'
            }`}
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Format italic"
            aria-pressed={toolbar.activeFormat === 'italic'}
            title="Italic (**text**) • Ctrl+I"
            onMouseDown={(e) => {
              e.preventDefault();
              applyFormat('italic');
            }}
            className={`inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition ${
              toolbar.activeFormat === 'italic'
                ? 'bg-accent text-white'
                : 'text-text-primary hover:bg-surface-elevated'
            }`}
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {isEmpty && placeholder && (
        <span className="pointer-events-none select-none absolute top-1.5 left-2.5 text-xs text-text-muted">
          {placeholder}
        </span>
      )}
      <div
        ref={editorRef}
        id={id}
        role="textbox"
        aria-label={ariaLabel}
        aria-multiline={multiline}
        lang={lang}
        contentEditable={!disabled}
        suppressContentEditableWarning
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onCopy={(e) => handleCopyOrCut(e, false)}
        onCut={(e) => handleCopyOrCut(e, true)}
        onMouseUp={updateToolbarPosition}
        onKeyUp={updateToolbarPosition}
        onBlur={() => setToolbar(null)}
        className={`w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-xs leading-relaxed text-text-primary outline-none transition focus:border-accent ${
          disabled ? 'cursor-default opacity-75' : 'cursor-text'
        } ${multiline ? minHeightClass : 'min-h-[32px]'} whitespace-pre-wrap [&_strong]:font-semibold [&_em]:italic`}
      />
    </div>
  );
}
