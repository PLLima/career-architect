import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  FocusAreaIconDisplay,
  LucideIconPicker,
} from './LucideIconPicker';
import {
  normalizeLucideIconKey,
  resolveLucideIcon,
} from './lucideIconRegistry';
import { FormattedCareerText, RichTextEditor } from './RichTextEditor';
import {
  findFrameworkSpec,
  isNativeLanguageLevel,
  matchFrameworkLevelCode,
  NATIVE_LEVEL_LABELS,
} from './languageFrameworks';

describe('FormattedCareerText & RichTextEditor', () => {
  it('renders *bold* as <strong> and **italic** as <em>', () => {
    const { container } = render(
      <FormattedCareerText text="Led *Python* and **C++** projects." />,
    );
    expect(container.querySelector('strong')?.textContent).toBe('Python');
    expect(container.querySelector('em')?.textContent).toBe('C++');
  });

  it('auto-formats *bold* and **italic** delimiters as the user types', () => {
    const onChange = vi.fn();
    render(
      <RichTextEditor
        ariaLabel="Bio editor"
        value=""
        onChange={onChange}
        placeholder="Write bio"
      />,
    );

    const textbox = screen.getByRole('textbox', { name: 'Bio editor' });
    // Type *bold*
    const textNode = document.createTextNode('Built *Next.js*');
    textbox.innerHTML = '';
    textbox.appendChild(textNode);
    const range = document.createRange();
    range.setStart(textNode, textNode.data.length);
    range.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);

    fireEvent.input(textbox);
    expect(textbox.querySelector('strong')?.textContent).toBe('Next.js');
    expect(onChange).toHaveBeenLastCalledWith('Built *Next.js*');

    // Type **italic**
    const italicNode = document.createTextNode(' and **fast**');
    textbox.appendChild(italicNode);
    const range2 = document.createRange();
    range2.setStart(italicNode, italicNode.data.length);
    range2.collapse(true);
    sel?.removeAllRanges();
    sel?.addRange(range2);

    fireEvent.input(textbox);
    expect(textbox.querySelector('em')?.textContent).toBe('fast');
    expect(onChange).toHaveBeenLastCalledWith('Built *Next.js* and **fast**');
  });

  it('shows floating selection toolbar on highlight and toggles bold/italic', () => {
    const onChange = vi.fn();
    render(
      <RichTextEditor
        ariaLabel="Highlights"
        value="Engineered low-latency pipelines"
        onChange={onChange}
      />,
    );

    const textbox = screen.getByRole('textbox', { name: 'Highlights' });
    const textNode = textbox.firstChild as Text;
    const range = document.createRange();
    range.setStart(textNode, 11);
    range.setEnd(textNode, 22); // "low-latency"
    range.getBoundingClientRect = () => ({
      top: 40,
      left: 80,
      width: 60,
      height: 16,
      bottom: 56,
      right: 140,
      x: 80,
      y: 40,
      toJSON: () => ({}),
    });
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);

    fireEvent.mouseUp(textbox);
    expect(screen.getByTestId('rich-selection-toolbar')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('button', { name: 'Format bold' }));
    expect(onChange).toHaveBeenLastCalledWith(
      'Engineered *low-latency* pipelines',
    );
    expect(
      screen.queryByTestId('rich-selection-toolbar'),
    ).not.toBeInTheDocument();

    // Select inside <strong> and toggle bold off via Ctrl+B
    const strongNode = textbox.querySelector('strong')!;
    const unwrapRange = document.createRange();
    unwrapRange.selectNodeContents(strongNode);
    sel?.removeAllRanges();
    sel?.addRange(unwrapRange);
    fireEvent.keyDown(textbox, { key: 'b', ctrlKey: true });
    expect(onChange).toHaveBeenLastCalledWith(
      'Engineered low-latency pipelines',
    );

    // Select "pipelines" and apply italic via floating toolbar button
    const tailNode = textbox.lastChild as Text;
    const italicRange = document.createRange();
    italicRange.setStart(tailNode, 1);
    italicRange.setEnd(tailNode, tailNode.data.length);
    italicRange.getBoundingClientRect = () => ({
      top: 40,
      left: 120,
      width: 50,
      height: 16,
      bottom: 56,
      right: 170,
      x: 120,
      y: 40,
      toJSON: () => ({}),
    });
    sel?.removeAllRanges();
    sel?.addRange(italicRange);
    fireEvent.keyUp(textbox);
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Format italic' }));
    expect(onChange).toHaveBeenLastCalledWith(
      'Engineered low-latency **pipelines**',
    );

    // Toggle italic off via Ctrl+I
    const emNode = textbox.querySelector('em')!;
    const emRange = document.createRange();
    emRange.selectNodeContents(emNode);
    sel?.removeAllRanges();
    sel?.addRange(emRange);
    fireEvent.keyDown(textbox, { key: 'i', metaKey: true });
    expect(onChange).toHaveBeenLastCalledWith(
      'Engineered low-latency pipelines',
    );
  });

  it('strips pasted formatting to plain text, blocks Enter in single-line mode, and hides toolbar when disabled or blurred', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <RichTextEditor
        ariaLabel="Single line"
        value="Initial"
        onChange={onChange}
        multiline={false}
      />,
    );

    const textbox = screen.getByRole('textbox', { name: 'Single line' });
    const enterEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    textbox.dispatchEvent(enterEvent);
    expect(enterEvent.defaultPrevented).toBe(true);

    // Paste plain text
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(textbox);
    range.collapse(false);
    sel?.removeAllRanges();
    sel?.addRange(range);

    fireEvent.paste(textbox, {
      clipboardData: { getData: () => ' Pasted' },
    });
    expect(onChange).toHaveBeenLastCalledWith('Initial Pasted');

    fireEvent.blur(textbox);
    expect(
      screen.queryByTestId('rich-selection-toolbar'),
    ).not.toBeInTheDocument();

    rerender(
      <RichTextEditor
        ariaLabel="Single line"
        value=""
        onChange={onChange}
        disabled
      />,
    );
    fireEvent.mouseUp(textbox);
    expect(
      screen.queryByTestId('rich-selection-toolbar'),
    ).not.toBeInTheDocument();
  });
});

describe('LucideIconPicker & icon resolution', () => {
  it('normalizes kebab/PascalCase keys and falls back cleanly', () => {
    expect(normalizeLucideIconKey('BarChart3')).toBe('bar-chart-3');
    expect(normalizeLucideIconKey('brain')).toBe('brain');
    expect(normalizeLucideIconKey('')).toBe('code');
    expect(resolveLucideIcon('brain')).toBeTruthy();
    expect(resolveLucideIcon('nonexistent-icon')).toBe(resolveLucideIcon('code'));
  });

  it('filters icons by keyword and selects an icon key', () => {
    const onChange = vi.fn();
    render(<LucideIconPicker value="code" onChange={onChange} />);
    const { container } = render(<FocusAreaIconDisplay name="server" />);
    expect(container.querySelector('svg')).toBeInTheDocument();

    const search = screen.getByLabelText('Search Lucide icons');
    fireEvent.change(search, { target: { value: 'quant' } });
    fireEvent.click(screen.getByRole('option', { name: 'trending-up' }));
    expect(onChange).toHaveBeenCalledWith('trending-up');

    fireEvent.change(search, { target: { value: 'zzzz-no-match' } });
    expect(
      screen.getByText(/No matching Lucide icons found/i),
    ).toBeInTheDocument();
  });
});

describe('languageFrameworks helpers', () => {
  it('detects native language labels across locales', () => {
    expect(isNativeLanguageLevel(NATIVE_LEVEL_LABELS)).toBe(true);
    expect(isNativeLanguageLevel({ en: 'Fluent – C1' })).toBe(false);
    expect(isNativeLanguageLevel(undefined)).toBe(false);
  });

  it('finds framework specs and matches existing proficiency codes', () => {
    expect(findFrameworkSpec('cefr')?.id).toBe('CEFR');
    expect(findFrameworkSpec('unknown')).toBeUndefined();
    expect(
      matchFrameworkLevelCode('CEFR', {
        en: 'Fluent – C1',
        fr: 'Courant – C1',
      }),
    ).toBe('C1');
    expect(matchFrameworkLevelCode('JLPT', { en: 'Advanced – JLPT N1' })).toBe(
      'N1',
    );
    expect(matchFrameworkLevelCode('CEFR', { en: 'Custom' })).toBe('');
    expect(matchFrameworkLevelCode('UNKNOWN', { en: 'C1' })).toBe('');
  });
});
