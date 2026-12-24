import { contrast, parseHex, type Rgb, toHex } from './color.ts';
import type { Measure, TextRun } from './scene.ts';

const LINE_HEIGHT = 1.02;
/** Height of a capital in the title and credits faces, as a fraction of the type size. */
export const CAP = 0.69;
const CHARCOAL: Rgb = [27, 27, 28];
const STOCK: Rgb = [244, 243, 238];

/** Charcoal or stock, whichever reads better on the background, plus a quieter mix of it. */
export function inkFor(background: string): { ink: string; quiet: string } {
  const paper = parseHex(background) ?? STOCK;
  const ink = contrast(CHARCOAL, paper) >= contrast(STOCK, paper) ? CHARCOAL : STOCK;
  const mixed = ink.map((v, i) => Math.round(v * 0.7 + (paper[i] as number) * 0.3)) as [
    number,
    number,
    number,
  ];
  return { ink: toHex(ink), quiet: toHex(contrast(mixed, paper) >= 4.5 ? mixed : ink) };
}

/** Collapses whitespace and drops control characters, which are illegal in XML. */
export function cleanTitle(title: string): string {
  return title
    .replace(/\s+/g, ' ')
    .replace(/[\p{Cc}\p{Cs}\uFFFE\uFFFF]/gu, '')
    .trim();
}

function wrap(text: string, fits: (line: string) => boolean): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const joined = line ? `${line} ${word}` : word;
    if (fits(joined)) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    // A single word wider than the box is broken between characters.
    for (const char of word) {
      if (line && !fits(line + char)) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Sets the title at the largest size that fits the box, wrapping as needed. The height of the
 * box runs from the top of the first capitals to the last baseline.
 */
export function fitTitle(
  title: string,
  box: { w: number; h: number },
  maxSize: number,
  minSize: number,
  measure: Measure,
): { lines: string[]; size: number } {
  const at = (size: number) => (line: string) => measure(line, 'title', size) <= box.w;
  const room = (size: number) =>
    Math.max(1, 1 + Math.floor((box.h - size * CAP) / (size * LINE_HEIGHT)));
  const step = Math.max(1, (maxSize - minSize) / 16);
  for (let size = maxSize; size >= minSize; size -= step) {
    const lines = wrap(title, at(size));
    const breaksWord = lines.join(' ') !== title;
    if (lines.length <= room(size) && !breaksWord) return { lines, size };
  }
  const lines = wrap(title, at(minSize));
  const kept = lines.slice(0, room(minSize));
  if (kept.length < lines.length) {
    let last = kept.pop() as string;
    while (last && !at(minSize)(`${last}…`)) last = last.slice(0, -1);
    kept.push(`${last.trimEnd()}…`);
  }
  return { lines: kept, size: minSize };
}

/** Sets lines of one size, the first or the last of them on `baseline`. */
export function setLines(
  lines: readonly string[],
  at: { x: number; baseline: number; from: 'first' | 'last' },
  style: Pick<TextRun, 'font' | 'size' | 'fill'>,
  leading = LINE_HEIGHT,
): TextRun[] {
  const start = at.from === 'first' ? 0 : 1 - lines.length;
  return lines.map((text, i) => ({
    ...style,
    text,
    x: at.x,
    y: at.baseline + (start + i) * style.size * leading,
  }));
}
