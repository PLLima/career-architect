import { toRichRuns } from './careerRichText';

const RANGES: readonly [first: number, last: number, bold: number][] = [
  [0x41, 0x5a, 0x1d5d4], // A–Z
  [0x61, 0x7a, 0x1d5ee], // a–z
  [0x30, 0x39, 0x1d7ec], // 0–9
];

/** `text` in the bold letters of Unicode's mathematical alphabet; accents are kept. */
export function toBoldLetters(text: string): string {
  return Array.from(text.normalize('NFD'))
    .map((char) => {
      const code = char.codePointAt(0) ?? 0;
      const range = RANGES.find(([first, last]) => code >= first && code <= last);
      return range ? String.fromCodePoint(range[2] + code - range[0]) : char;
    })
    .join('')
    .normalize('NFC');
}

/** Career rich text as plain text whose bold survives in boxes without formatting. */
export function richToBoldLetters(text: string): string {
  return toRichRuns(text)
    .map((run) => (run.style === 'bold' ? toBoldLetters(run.text) : run.text))
    .join('');
}
