import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  FocusAreaIconDisplay,
  LucideIconPicker,
} from './LucideIconPicker';
import { FormattedCareerText, RichTextEditor } from './RichTextEditor';
import {
  findFrameworkSpec,
  isNativeLanguageLevel,
  matchFrameworkLevelCode,
  NATIVE_LEVEL_LABELS,
} from './languageFrameworks';
import {
  normalizeLucideIconKey,
  resolveLucideIcon,
} from './lucideIconRegistry';

function mockRect(range: Range) {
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
}

describe('FormattedCareerText & RichTextEditor', () => {
  it('renders *bold* as <strong> and **italic** as <em>', () => {
    const { container } = render(
      <FormattedCareerText text="Led *Python* and **C++** projects." />,
    );
    expect(container.querySelector('strong')?.textContent).toBe('Python');
    expect(container.querySelector('em')?.textContent).toBe('C++');
  });

  it('auto-formats *bold* and **italic** and keeps subsequent typing strictly plain even if browser pulls text into <strong>', () => {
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
    const sel = window.getSelection()!;

    // Type *dada*
    const node1 = document.createTextNode('*dada*');
    textbox.innerHTML = '';
    textbox.appendChild(node1);
    const r1 = document.createRange();
    r1.setStart(node1, node1.data.length);
    r1.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r1);
    fireEvent.input(textbox);
    expect(textbox.querySelector('strong')?.textContent).toBe('dada');
    expect(onChange).toHaveBeenLastCalledWith('*dada*');

    // Simulate WebKitGTK stubbornly inserting subsequent typing INSIDE <strong>
    const strongEl = textbox.querySelector('strong')!;
    const strongText = strongEl.firstChild as Text;
    strongText.data = 'dada plain';
    const r2 = document.createRange();
    r2.setStart(strongText, strongText.data.length);
    r2.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r2);
    fireEvent.input(textbox);

    // Editor splits the newly typed suffix out to plain text!
    expect(textbox.querySelector('strong')?.textContent).toBe('dada');
    expect(onChange).toHaveBeenLastCalledWith('*dada* plain');
    expect(textbox.querySelector('strong em')).toBeNull();
  });

  it('shows active state in floating toolbar, supports Bold<->Italic switching, and undoes with Ctrl+B / Ctrl+I', () => {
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
    mockRect(range);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);

    // Selection is plain -> neither toolbar button is active
    fireEvent.mouseUp(textbox);
    const boldBtn = screen.getByRole('button', { name: 'Format bold' });
    const italicBtn = screen.getByRole('button', { name: 'Format italic' });
    expect(boldBtn).toHaveAttribute('aria-pressed', 'false');
    expect(italicBtn).toHaveAttribute('aria-pressed', 'false');

    // Click Bold -> turns bold, selection stays preserved, Bold button becomes active
    fireEvent.mouseDown(boldBtn);
    expect(onChange).toHaveBeenLastCalledWith(
      'Engineered *low-latency* pipelines',
    );
    expect(
      screen.getByRole('button', { name: 'Format bold' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('button', { name: 'Format italic' }),
    ).toHaveAttribute('aria-pressed', 'false');

    // Click Italic on already-bold selection -> switches cleanly from Bold to Italic (never bold+italic!)
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Format italic' }));
    expect(onChange).toHaveBeenLastCalledWith(
      'Engineered **low-latency** pipelines',
    );
    expect(textbox.querySelector('strong em')).toBeNull();
    expect(textbox.querySelector('em strong')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Format italic' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('button', { name: 'Format bold' }),
    ).toHaveAttribute('aria-pressed', 'false');

    // Press Ctrl+I on already-italic selection -> undoes back to plain!
    fireEvent.keyDown(textbox, { key: 'i', ctrlKey: true });
    expect(onChange).toHaveBeenLastCalledWith(
      'Engineered low-latency pipelines',
    );

    // Press Ctrl+B -> bold, then Ctrl+B again -> plain!
    fireEvent.keyDown(textbox, { key: 'b', ctrlKey: true });
    expect(onChange).toHaveBeenLastCalledWith(
      'Engineered *low-latency* pipelines',
    );
    fireEvent.keyDown(textbox, { key: 'b', metaKey: true });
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

    const sel = window.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(textbox);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);

    fireEvent.paste(textbox, {
      clipboardData: { getData: () => ' Pasted' },
    });
    expect(onChange).toHaveBeenLastCalledWith('Initial Pasted');

    // Collapsed Ctrl+B arms plain breakout cleanly without error
    fireEvent.keyDown(textbox, { key: 'b', ctrlKey: true });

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
    expect(resolveLucideIcon('nonexistent-icon')).toBe(
      resolveLucideIcon('code'),
    );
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
