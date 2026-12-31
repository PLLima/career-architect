interface Block {
  isList: boolean;
  lines: string[];
}

const POINT = /^\s*[-•*–]\s+/;

/** The lines of a text, with the points that follow each other in one block. */
function blocksOf(text: string): Block[] {
  const blocks: Block[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) {
      continue;
    }
    const isList = POINT.test(line);
    const last = blocks.at(-1);
    if (isList && last?.isList) {
      last.lines.push(line.replace(POINT, ''));
    } else {
      blocks.push({ isList, lines: [isList ? line.replace(POINT, '') : line.trim()] });
    }
  }
  return blocks;
}

/** A short line without a full stop that others follow, as headings are in a text. */
const isHeading = (blocks: readonly Block[], at: number) => {
  const [line] = blocks[at].lines;
  const next = blocks[at + 1];
  return (
    !blocks[at].isList &&
    line.length <= 80 &&
    !/[.;,!]$/.test(line) &&
    next !== undefined &&
    (next.isList || line.endsWith(':') || next.lines[0].length > 120)
  );
};

/** A text somebody else wrote, with its paragraphs, its lists and its headings told apart. */
export function PlainText({ text }: { text: string }) {
  const blocks = blocksOf(text);
  return (
    <div className="max-w-prose cursor-text select-text space-y-2 text-xs leading-relaxed wrap-anywhere text-text-primary">
      {blocks.map((block, index) =>
        block.isList ? (
          <ul key={index} className="list-disc space-y-0.5 pl-4 marker:text-text-muted">
            {block.lines.map((line, at) => (
              <li key={at}>{line}</li>
            ))}
          </ul>
        ) : (
          <p key={index} className={isHeading(blocks, index) ? 'pt-1 font-semibold' : undefined}>
            {block.lines[0]}
          </p>
        ),
      )}
    </div>
  );
}
