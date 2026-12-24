import { contrast, parseHex, type Rgb, toHex } from './color.ts';
import type { Measure, TextRun } from './scene.ts';

/** A line of text before it has been measured. */
export type Line = Omit<TextRun, 'width'>;

const LINE_HEIGHT = 1.02;
/** For letters taller than plain capitals, whose lines would touch. */
const TALL_LINE_HEIGHT = 1.2;
/** Accented capitals, emoji, and scripts that stack marks above or below their letters. */
const TALL =
  /\p{Lu}\p{M}|\p{Extended_Pictographic}|[\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}\p{sc=Tibetan}\p{sc=Arabic}\p{sc=Hebrew}\p{sc=Devanagari}\p{sc=Bengali}\p{sc=Tamil}\p{sc=Telugu}\p{sc=Malayalam}\p{sc=Kannada}\p{sc=Gujarati}\p{sc=Gurmukhi}\p{sc=Sinhala}]/u;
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

/** What cameras, encoders and download sites add to a file name. */
const TECHNICAL =
  /^(\d{3,4}[pi]|\d{3,4}x\d{3,4}|[248]k|\d{2,3}fps|u?hd|hdr|sdr|[hx]\.?26[45]|hevc|avc|av1|vp[89]|aac|10bit|web-?(dl|rip)|blu-?ray|b[dr]rip)$/i;
const SMALL_WORDS = /^(a|an|and|at|by|for|from|in|of|on|or|the|to|with)$/;

/** A title to start from: `night_ferry-1080p.mp4` becomes `Night Ferry`. */
export function titleFromFile(name: string): string {
  const stem = name.replace(/\.[^.]+$/, '');
  // With real spaces in the name, a hyphen is part of a word.
  const words = stem.split(/\s/.test(stem) ? /[_\s]+/ : /[_.\s-]+/).filter(Boolean);
  const named = words.filter((word) => !TECHNICAL.test(word));
  const kept = named.length > 0 ? named : words;
  const isPlain = !/\p{Lu}/u.test(kept.join(''));
  const title = kept
    // NightFerryCrossing has its capitals for spaces. One alone may be a name such as McKay.
    .map((word) =>
      /(\p{Ll}\p{Lu}.*){2}/u.test(word) ? word.replace(/(\p{Ll})(?=\p{Lu})/gu, '$1 ') : word,
    )
    .map((word, i) =>
      isPlain && (i === 0 || !SMALL_WORDS.test(word))
        ? word.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase())
        : word,
    )
    .join(' ');
  return title.slice(0, 60).trim() || 'Untitled';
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

/** A title may be set this much smaller than it could be if that saves a line. */
const FEWER_LINES = 0.82;
/** A word too long for the box may take the title down to this fraction of the usual minimum. */
const SMALLEST = 0.75;

/** The narrowest setting that keeps the line count, so no line is left with one short word. */
function balance(title: string, lines: string[], width: (line: string) => number): string[] {
  let best = lines;
  for (;;) {
    const widest = Math.max(...best.map(width));
    const next = wrap(title, (line) => width(line) < widest);
    const isNarrower = Math.max(...next.map(width)) < widest;
    if (!isNarrower || next.length > lines.length || next.join(' ') !== title) return best;
    best = next;
  }
}

export interface FittedTitle {
  lines: string[];
  size: number;
  /** Distance between two lines, as a fraction of the size. */
  leading: number;
  /** False if the title had to be cut short or a word broken. */
  whole: boolean;
}

/**
 * Sets the title as large as fits the box, in as few lines as that allows. The height of the
 * box runs from the top of the first capitals to the last baseline.
 */
export function fitTitle(
  title: string,
  box: { w: number; h: number },
  maxSize: number,
  minSize: number,
  measure: Measure,
): FittedTitle {
  const leading = TALL.test(title.normalize('NFD')) ? TALL_LINE_HEIGHT : LINE_HEIGHT;
  const at = (size: number) => (line: string) => measure(line, 'title', size) <= box.w;
  const room = (size: number) =>
    Math.max(1, 1 + Math.floor((box.h - size * CAP) / (size * leading)));
  const fit = (size: number): FittedTitle | null => {
    const lines = wrap(title, at(size));
    const isWhole = lines.length <= room(size) && lines.join(' ') === title;
    return isWhole ? { lines, size, leading, whole: true } : null;
  };
  // The exact size at which the longest word fits, or the loop could step over it.
  const widestWord = Math.max(...title.split(' ').map((word) => measure(word, 'title', 1)));
  const wordSize = (box.w / widestWord) * 0.999;
  const floor = Math.min(minSize, Math.max(minSize * SMALLEST, wordSize));

  const step = Math.max(1, (maxSize - minSize) / 16);
  const sizes: number[] = [];
  for (let size = maxSize; size >= minSize; size -= step) sizes.push(size);
  const fitted = [...sizes, floor].map(fit).filter((f) => f !== null);
  const largest = fitted[0];
  if (largest) {
    const best = fitted
      .filter(({ size }) => size >= largest.size * FEWER_LINES)
      .reduce((a, b) => (b.lines.length < a.lines.length ? b : a));
    const width = (line: string) => measure(line, 'title', best.size);
    return { ...best, lines: balance(title, best.lines, width) };
  }

  const lines = wrap(title, at(floor));
  const kept = lines.slice(0, room(floor));
  if (kept.length < lines.length) {
    let last = kept.pop() as string;
    while (last && !at(floor)(`${last}…`)) last = last.slice(0, -1);
    kept.push(`${last.trimEnd()}…`);
  }
  return { lines: kept, size: floor, leading, whole: false };
}

/** Sets lines of one size, the first or the last of them on `baseline`. */
export function setLines(
  lines: readonly string[],
  at: { x: number; baseline: number; from: 'first' | 'last' },
  style: Pick<Line, 'font' | 'size' | 'fill'>,
  leading = LINE_HEIGHT,
): Line[] {
  const start = at.from === 'first' ? 0 : 1 - lines.length;
  return lines.map((text, i) => ({
    ...style,
    text,
    x: at.x,
    y: at.baseline + (start + i) * style.size * leading,
  }));
}
