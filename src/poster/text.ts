import type { Align, Case, TextStyle } from '../doc/document.ts';
import type { TypeBook } from '../type/library.ts';
import type { SetLine } from '../type/typesetter.ts';
import type { Node } from './scene.ts';

export type BlockStyle = Omit<TextStyle, 'size' | 'turn' | 'color'>;

/** Lines of text at one size. Heights count from the top of the first line to the last baseline. */
export interface Block {
  size: number;
  width: number;
  height: number;
  /** How far letters such as g reach below the last baseline. */
  descent: number;
  lines: { set: SetLine; baseline: number; indent: number }[];
  /** A word before the text that says what it is, in a quieter color. */
  label: SetLine | null;
  /** Whether it is larger than the room it was given. */
  overflows: boolean;
}

export function inCase(text: string, letters: Case): string {
  switch (letters) {
    case 'upper':
      return text.toLocaleUpperCase('en');
    case 'lower':
      return text.toLocaleLowerCase('en');
    case 'title':
      return text.replace(/\p{L}[\p{L}\p{M}'’]*/gu, (word) => {
        const [first = '', ...rest] = word;
        return first.toLocaleUpperCase('en') + rest.join('').toLocaleLowerCase('en');
      });
    default:
      return text;
  }
}

/** Collapses spaces, but keeps the line breaks that the user has typed. */
export const cleanText = (text: string): string =>
  text
    .replace(/[^\P{Cc}\n]|\p{Cs}|[\uFFFE\uFFFF]/gu, ' ')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/^\n+|\n+$/g, '');

/** Scripts that write without spaces, where a line can break between any two words. */
const UNSPACED =
  /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u;

interface Piece {
  text: string;
  /** Whether a space comes before it when it does not start a line. */
  spaced: boolean;
}
function pieces(line: string): Piece[] {
  return line.split(' ').flatMap((word) => {
    if (!UNSPACED.test(word)) return [{ text: word, spaced: true }];
    const parts: string[] = [];
    for (const { segment, isWordLike } of new Intl.Segmenter(undefined, {
      granularity: 'word',
    }).segment(word)) {
      // A line must not start with a comma or a closing bracket.
      if (isWordLike || parts.length === 0) parts.push(segment);
      else parts[parts.length - 1] += segment;
    }
    return parts.map((text, i) => ({ text, spaced: i === 0 }));
  });
}
const joined = (some: readonly Piece[]) =>
  some.map(({ text, spaced }, i) => (spaced && i > 0 ? ` ${text}` : text)).join('');

type Widths = { pieces: Piece[]; widths: number[]; space: number };

/** Breaks at `limit` ems, or never if it is infinite. A word that is too long gets its own line. */
function wrap({ pieces: all, widths, space }: Widths, limit: number, indent: number): string[] {
  const lines: Piece[][] = [[]];
  let width = indent;
  all.forEach((piece, i) => {
    const own = widths[i] as number;
    const line = lines.at(-1) as Piece[];
    const more = line.length > 0 && piece.spaced ? space + own : own;
    if (line.length > 0 && width + more > limit + 1e-6) {
      lines.push([piece]);
      width = own;
    } else {
      line.push(piece);
      width += more;
    }
  });
  return lines.map(joined);
}

/** The narrowest limit at which the pieces still take no more than `count` lines. */
function narrowest(measured: Widths, count: number): number {
  const total = measured.widths.reduce((sum, w) => sum + w + measured.space, 0);
  let [low, high] = [Math.max(...measured.widths, 0), total];
  if (wrap(measured, low, 0).length <= count) return low;
  for (let i = 0; i < 18; i++) {
    const middle = (low + high) / 2;
    if (wrap(measured, middle, 0).length <= count) high = middle;
    else low = middle;
  }
  return high;
}

export interface Room {
  w: number;
  /** Infinite if the text may grow downwards. */
  h: number;
  /** The size it is set at, or at most if `fits`. */
  size: number;
  /** Whether it is made smaller to fit. Otherwise it keeps its size and may overflow. */
  fits: boolean;
  /** Words such as `Director`, set before the text. */
  label?: string | undefined;
  maxLines?: number;
}

/** The most that the space beside the first and the last letter of a line comes to, in ems. */
const BEARINGS = 0.3;

/** Sets text in a box. `null` if there is nothing to show. */
export function setBlock(raw: string, style: BlockStyle, room: Room, book: TypeBook): Block | null {
  const text = inCase(cleanText(raw), style.case);
  if (!text) return null;
  const { size: most, fits, w, h, maxLines = 40 } = room;
  const label = room.label ? book.set(room.label, style) : null;
  const space = book.set('n n', style).advance - 2 * book.set('n', style).advance;
  const indent = label ? label.advance + Math.max(space * 2, 0.5) : 0;
  const paragraphs = text.split('\n').map((line): Widths => {
    const all = style.wrap ? pieces(line) : [{ text: line, spaced: true }];
    return { pieces: all, widths: all.map((p) => book.set(p.text, style).advance), space };
  });
  const { capital } = book.metrics(style);

  const build = (lines: string[], size: number): Block => {
    const set = lines.map((line) => book.set(line, style));
    // Accents may stand higher than capitals. They need the room, or they would be cut off.
    const above = Math.max(capital, ...(set[0]?.ink ? [-set[0].ink.top] : []));
    const inkWidth = (line: SetLine) => (line.ink ? line.ink.right - line.ink.left : 0);
    const width = Math.max(...set.map((line, i) => inkWidth(line) + (i === 0 ? indent : 0)));
    const height = above + (set.length - 1) * style.leading;
    const descent = Math.max(0, set.at(-1)?.ink?.bottom ?? 0);
    return {
      size,
      width: width * size,
      height: height * size,
      descent: descent * size,
      label,
      lines: set.map((line, i) => ({
        set: line,
        baseline: (above + i * style.leading) * size,
        indent: i === 0 ? indent * size : 0,
      })),
      overflows: width * size > w * 1.002 || height * size > h * 1.002,
    };
  };
  const broken = (size: number, limit: number) =>
    build(
      paragraphs.flatMap((p, i) => {
        const lines = wrap(p, limit, i === 0 ? indent : 0);
        // As many lines, but of about the same length, so that no word is left alone at the end.
        if (lines.length === 1 || (i === 0 && indent > 0)) return lines;
        return wrap(p, narrowest(p, lines.length) * 1.0001, 0);
      }),
      size,
    );
  const at = (size: number) => {
    const block = broken(size, w / size);
    // Words are measured with the space around their letters. Ink alone may have room on fewer
    // lines, as in a box that was drawn around it.
    const tight = broken(size, w / size + BEARINGS);
    return tight.lines.length < block.lines.length && tight.width <= w * 1.002 ? tight : block;
  };
  if (!fits) return at(most);

  // For every number of lines, the narrowest way to break them is the one that can be largest.
  let best: Block | null = null;
  const words = Math.max(...paragraphs.map((p) => p.pieces.length));
  for (let count = 1; count <= Math.min(words, maxLines); count++) {
    const lines = paragraphs.flatMap((p) => wrap(p, narrowest(p, count) * 1.0001, 0));
    const unit = build(lines, 1);
    const size = Math.min(most, w / unit.width, h / Math.max(1e-6, unit.height));
    if (!best || size > best.size * 1.04) best = build(lines, size);
    if (size >= most) break;
  }
  if (best && indent > 0 && best.lines.length > 1) return at(best.size);
  return best;
}

/** Draws a block with the top of its first line at `y`. Ink, not bearings, sits on the edge. */
export function paintBlock(
  block: Block,
  { x, y, w }: { x: number; y: number; w: number },
  align: Align,
  color: string,
  quiet: string,
): Node[] {
  const nodes: Node[] = [];
  const put = (set: SetLine, left: number, baseline: number, fill: string) => {
    const d = set.outline(left, baseline, block.size);
    if (d) nodes.push({ kind: 'path', d, fill });
    for (const { text, x: offset, width } of set.live) {
      nodes.push({
        kind: 'text',
        ...{ text, x: left + offset * block.size, y: baseline, size: block.size },
        ...{ width: width * block.size, color: fill },
      });
    }
  };
  for (const { set, baseline, indent } of block.lines) {
    if (!set.ink) continue;
    const width = (set.ink.right - set.ink.left) * block.size + indent;
    const spare = w - width;
    const start = x + (align === 'left' ? 0 : align === 'right' ? spare : spare / 2);
    if (indent > 0 && block.label) {
      const own = (block.label.ink?.left ?? 0) * block.size;
      put(block.label, start - own, y + baseline, quiet);
    }
    put(set, start + indent - set.ink.left * block.size, y + baseline, color);
  }
  return nodes;
}
