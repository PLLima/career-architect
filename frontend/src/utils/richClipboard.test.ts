import { describe, expect, it, vi } from 'vitest';
import {
  CAREER_RICH_MIME,
  htmlToRichRuns,
  plainTextToRichRuns,
  readClipboardRuns,
  sliceRichRuns,
  writeClipboardRuns,
} from './richClipboard';
import { serializeRichRuns, type RichRun } from './careerRichText';

function clipboardWith(data: Record<string, string>) {
  return { getData: (type: string) => data[type] ?? '' };
}

const notation = (runs: RichRun[]) => serializeRichRuns(runs);

describe('sliceRichRuns', () => {
  it('slices across run boundaries and keeps styles', () => {
    const runs: RichRun[] = [
      { text: 'Built ', style: 'plain' },
      { text: 'Kafka', style: 'bold' },
      { text: ' and ', style: 'plain' },
      { text: 'Rust', style: 'italic' },
    ];
    expect(sliceRichRuns(runs, 3, 14)).toEqual([
      { text: 'lt ', style: 'plain' },
      { text: 'Kafka', style: 'bold' },
      { text: ' an', style: 'plain' },
    ]);
    expect(sliceRichRuns(runs, 0, 0)).toEqual([]);
    expect(sliceRichRuns(runs, 16, 99)).toEqual([{ text: 'Rust', style: 'italic' }]);
  });
});

describe('htmlToRichRuns', () => {
  it('maps semantic tags with the innermost formatting winning', () => {
    const runs = htmlToRichRuns(
      'Led <strong>Python</strong>, <em>C++</em> and <b>Go <i>services</i></b> <cite>daily</cite>',
    );
    expect(notation(runs)).toBe('Led *Python*, **C++** and *Go ***services** **daily**');
  });

  it('honours Google Docs inline CSS, including its font-weight:normal wrapper', () => {
    const html =
      '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1">' +
      '<p dir="ltr"><span style="font-weight:400;">Reduced latency by </span>' +
      '<span style="font-weight:700;">40%</span><span style="font-weight:400;"> using </span>' +
      '<span style="font-style:italic;">gRPC</span>' +
      '<span style="font-weight:700;font-style:italic;"> streaming</span></p></b>';
    expect(notation(htmlToRichRuns(html))).toBe(
      'Reduced latency by *40%* using **gRPC*** streaming*',
    );
  });

  it('turns formatting off for explicit normal styles and reads bolder/oblique', () => {
    expect(
      notation(htmlToRichRuns('<strong>Kept <span style="font-weight: normal">plain</span></strong>')),
    ).toBe('*Kept *plain');
    expect(
      notation(htmlToRichRuns('<em>Soft <span style="font-style:normal">plain</span></em>')),
    ).toBe('**Soft **plain');
    expect(
      notation(htmlToRichRuns('<span style="font-weight:bolder">A</span><span style="font-style:oblique">B</span>')),
    ).toBe('*A***B**');
    expect(notation(htmlToRichRuns('<span style="font-weight:500">Medium</span>'))).toBe('Medium');
  });

  it('collapses source whitespace and maps blocks and <br> to line breaks', () => {
    const html = `
      <html><head><title>Ignored</title><style>p{}</style></head><body>
        <!--StartFragment-->
        <p>
          First   <b>bold</b>
          line&nbsp;&nbsp;here
        </p>
        <ul><li>Item one</li><li>Item <i>two</i> </li></ul>
        Tail<br>after break<script>alert(1)</script>
      </body></html>`;
    expect(notation(htmlToRichRuns(html))).toBe(
      'First *bold* line  here\nItem one\nItem **two**\nTail\nafter break',
    );
  });

  it('drops leading/trailing breaks and zero-width characters', () => {
    expect(notation(htmlToRichRuns('<br><br>\u200BHello<br><br>'))).toBe('Hello');
    expect(htmlToRichRuns('<p> </p>')).toEqual([]);
  });
});

describe('plainTextToRichRuns', () => {
  it('normalizes Windows and classic Mac line endings and parses notation', () => {
    expect(plainTextToRichRuns('A *b*\r\nC\rD')).toEqual([
      { text: 'A ', style: 'plain' },
      { text: 'b', style: 'bold' },
      { text: '\nC\nD', style: 'plain' },
    ]);
  });
});

describe('readClipboardRuns', () => {
  it('prefers exact Career Architect notation', () => {
    const runs = readClipboardRuns(
      clipboardWith({
        [CAREER_RICH_MIME]: 'Exact *bold*',
        'text/html': '<em>ignored</em>',
        'text/plain': 'ignored',
      }),
    );
    expect(notation(runs)).toBe('Exact *bold*');
  });

  it('uses formatted HTML, but plain text when the HTML carries no formatting', () => {
    expect(
      notation(readClipboardRuns(clipboardWith({ 'text/html': '<b>Bold</b> text', 'text/plain': 'Bold text' }))),
    ).toBe('*Bold* text');
    expect(
      notation(
        readClipboardRuns(clipboardWith({ 'text/html': '<p>Line one</p><p>Line two</p>', 'text/plain': 'Line one\n\nLine two' })),
      ),
    ).toBe('Line one\n\nLine two');
    expect(
      notation(readClipboardRuns(clipboardWith({ 'text/html': '<b> </b>', 'text/plain': 'Fallback' }))),
    ).toBe('Fallback');
    expect(readClipboardRuns(clipboardWith({}))).toEqual([]);
  });
});

describe('writeClipboardRuns', () => {
  const runs: RichRun[] = [
    { text: 'Use ', style: 'plain' },
    { text: '<Rust>', style: 'bold' },
    { text: '\nand ', style: 'plain' },
    { text: 'Go', style: 'italic' },
  ];

  it('writes plain text, escaped HTML and exact notation', () => {
    const setData = vi.fn();
    writeClipboardRuns({ setData }, runs);
    expect(setData).toHaveBeenCalledWith('text/plain', 'Use <Rust>\nand Go');
    expect(setData).toHaveBeenCalledWith(
      'text/html',
      'Use <strong>&lt;Rust&gt;</strong><br>and <em>Go</em>',
    );
    expect(setData).toHaveBeenCalledWith(CAREER_RICH_MIME, 'Use *<Rust>*\nand **Go**');
  });

  it('keeps plain and HTML flavours when the webview rejects custom types', () => {
    const setData = vi.fn((type: string) => {
      if (type === CAREER_RICH_MIME) {
        throw new DOMException('Unsupported', 'NotSupportedError');
      }
    });
    expect(() => writeClipboardRuns({ setData }, runs)).not.toThrow();
    expect(setData).toHaveBeenCalledTimes(3);
  });
});
