import type { Align, Edition, TextStyle } from '../doc/document.ts';
import type { Box } from './scene.ts';
import type { Block } from './text.ts';

/** An element of text that the layout places, with its words. */
export interface Item {
  id: string;
  isTitle: boolean;
}

/** Text that has found its place. */
export interface Placed {
  id: string;
  block: Block;
  /** The box that its lines are aligned in. */
  box: Box;
  align: Align;
  turn: TextStyle['turn'];
}

export interface Column {
  x: number;
  w: number;
  align: Align;
}

/** What a scheme works with. All lengths are in units of the sheet. */
export interface Plan {
  edition: Edition;
  width: number;
  height: number;
  short: number;
  margin: number;
  gap: number;
  /** The part of the sheet that the user wants to give to the picture. */
  artShare: number;
  /** Whether the picture may run to the edges. */
  bleeds: boolean;
  title: Item | null;
  /** Other title, subtitle: what stands beside the title. */
  heads: readonly Item[];
  details: readonly Item[];
  /** Sets the title as large as fits, up to `most` units. */
  fitTitle(room: { w: number; h: number }, most: number, maxLines?: number): Block | null;
  /** Sets items at their own size, made smaller together if they are too high for `h`. */
  stack(items: readonly Item[], w: number, h: number, scale?: number): Stack;
}
export interface Stack {
  height: number;
  /** The width that the widest line takes. */
  width: number;
  place(column: Column, top: number): Placed[];
}

export interface Arrangement {
  art: Box;
  texts: Placed[];
  /** Paper that text stands on where the picture fills the sheet. */
  card?: Box;
}

export interface Scheme {
  id: string;
  label: string;
  note: string;
  /** The parts of the sheet that the picture can be given, `null` if this has no say in it. */
  artShares: readonly [min: number, max: number] | null;
  /** Whether the space between parts is seen. */
  usesGap: boolean;
  /** Why the picture cannot be let to the edges, or kept from them, by choice. */
  edges?: string;
  arrange(plan: Plan): Arrangement;
}
const FREE = { artShares: [0.3, 0.95], usesGap: true } as const;

const put = (
  item: Item,
  block: Block,
  box: Omit<Box, 'h'>,
  align: Align,
  turn: TextStyle['turn'] = 'none',
): Placed => ({ id: item.id, block, box: { ...box, h: block.height }, align, turn });

/** Letters may hang into the margin, but never closer to the edge than half of it. */
const lift = (block: Block | null, margin: number) =>
  block ? Math.max(0, block.descent - margin * 0.5) : 0;

/** The box for the picture above a line, to the edges or inside the margins. */
const above = ({ width, margin, bleeds, gap }: Plan, top: number): Box =>
  bleeds
    ? { x: 0, y: 0, w: width, h: top - gap }
    : { x: margin, y: margin, w: width - margin * 2, h: top - gap - margin };

/** Splits items over two columns so that both are about equally high. */
function halves(items: readonly Item[]): [Item[], Item[]] {
  const middle = Math.ceil(items.length / 2);
  return [items.slice(0, middle), items.slice(middle)];
}

/** Title and details share the foot, on one last baseline. */
const foot: Scheme = {
  id: 'foot',
  label: 'Foot',
  note: 'Title and facts in one line below the picture',
  ...FREE,
  arrange(plan) {
    const { width, height, margin, gap, short, title, heads, details } = plan;
    const inner = width - margin * 2;
    const room = height * (1 - plan.artShare) - margin;
    const wide = title || heads.length ? inner * (width > height ? 0.42 : 0.46) : inner;
    const facts = plan.stack(details, wide, Math.max(short * 0.09, room));
    const own = Math.min(facts.width, wide);
    const left = details.length ? inner - own - gap * 1.5 : inner;
    const under = plan.stack(heads, left, room * 0.5);
    const most = Math.max(short * 0.075, room - under.height - short * 0.018);
    const block = title && plan.fitTitle({ w: left, h: most }, short * 0.17);
    const space = under.height ? short * 0.018 + (block?.descent ?? 0) * 0.9 : 0;
    const raise = Math.max(lift(block && !under.height ? block : null, margin), 0);
    const base = height - margin - raise;
    const texts: Placed[] = [];
    const high = (block?.height ?? 0) + space + under.height;
    if (title && block)
      texts.push(put(title, block, { x: margin, y: base - high, w: left }, 'left'));
    texts.push(...under.place({ x: margin, w: left, align: 'left' }, base - under.height));
    const x = title || heads.length ? width - margin - own : margin;
    texts.push(...facts.place({ x, w: own, align: 'left' }, base - facts.height));
    const tallest = Math.max(high, facts.height);
    return { art: tallest ? above(plan, base - tallest) : whole(plan), texts };
  },
};

const whole = ({ width, height, margin, bleeds }: Plan): Box =>
  bleeds
    ? { x: 0, y: 0, w: width, h: height }
    : { x: margin, y: margin, w: width - margin * 2, h: height - margin * 2 };

/**
 * The width of a narrow column beside the picture: `w`, or up to `most` if the details need more, so
 * that names are not broken in a face with wide letters.
 */
const roomy = (plan: Plan, w: number, most: number) =>
  Math.max(w, Math.min(most, plan.stack(plan.details, most, plan.height).width * 1.001));

/** The title across the whole head, as wide as the sheet, and the details in columns at the foot. */
const headline: Scheme = {
  id: 'headline',
  label: 'Headline',
  note: 'The title across the full width, above the picture',
  ...FREE,
  arrange(plan) {
    const { width, height, margin, gap, short, title, heads, details } = plan;
    const inner = width - margin * 2;
    const room = Math.max(short * 0.12, height * (1 - plan.artShare));
    const block = title && plan.fitTitle({ w: inner, h: room * 0.95 }, height * 0.5, 3);
    const texts: Placed[] = [];
    if (title && block) texts.push(put(title, block, { x: margin, y: margin, w: inner }, 'left'));
    const groups = [...(heads.length ? [heads] : []), ...(details.length ? halves(details) : [])];
    const columns = groups.filter((group) => group.length > 0);
    const w = (inner - gap * (columns.length - 1)) / Math.max(1, columns.length);
    const stacks = columns.map((group) => plan.stack(group, w, height * 0.22));
    const high = Math.max(0, ...stacks.map((stack) => stack.height));
    const base = height - margin;
    stacks.forEach((stack, i) => {
      texts.push(...stack.place({ x: margin + i * (w + gap), w, align: 'left' }, base - high));
    });
    const top = block ? margin + block.height + Math.max(gap, block.descent + gap * 0.5) : margin;
    const bottom = high ? base - high - gap : plan.bleeds ? height : base;
    const isWide = plan.bleeds;
    const x = isWide ? 0 : margin;
    return {
      art: {
        x,
        y: block ? top : isWide ? 0 : margin,
        w: isWide ? width : inner,
        h: bottom - (block ? top : isWide ? 0 : margin),
      },
      texts,
    };
  },
};

/** A caption column beside the picture: the title at its head, the details at its foot. */
const side: Scheme = {
  id: 'side',
  label: 'Column',
  note: 'A column of text beside the picture',
  ...{ ...FREE, artShares: [0.5, 0.76] },
  arrange(plan) {
    const { width, height, margin, gap, short, title, heads, details, bleeds } = plan;
    const share = Math.min(0.5, Math.max(0.24, 1 - plan.artShare));
    const narrow = width * share + (width < height ? width * 0.06 : 0) - margin - gap;
    const w = roomy(plan, narrow, width * 0.32);
    const column = margin + w + gap;
    const facts = plan.stack(details, w, height * 0.5);
    const under = plan.stack(heads, w, height * 0.2);
    const space = under.height ? short * 0.025 : 0;
    const room = height - margin * 2 - facts.height - gap * 2 - under.height - space;
    const block = title && plan.fitTitle({ w, h: room }, short * 0.2, 6);
    const texts: Placed[] = [];
    if (title && block) texts.push(put(title, block, { x: margin, y: margin, w }, 'left'));
    const below = margin + (block ? block.height + block.descent + space : 0);
    texts.push(...under.place({ x: margin, w, align: 'left' }, below));
    texts.push(...facts.place({ x: margin, w, align: 'left' }, height - margin - facts.height));
    const art = bleeds
      ? { x: column, y: 0, w: width - column, h: height }
      : { x: column, y: margin, w: width - column - margin, h: height - margin * 2 };
    return { art, texts };
  },
};

/** The picture over the whole sheet, and the text on a label of paper, so that it can be read. */
const plate: Scheme = {
  id: 'plate',
  label: 'Label',
  note: 'The picture fills the sheet, the text stands on a paper label',
  ...{ artShares: null, usesGap: false, edges: 'This layout always fills the sheet.' },
  arrange(plan) {
    const { width, height, margin, short, title, heads, details } = plan;
    const pad = short * 0.032;
    const w = Math.min(width - margin * 2, short * (width > height ? 0.62 : 0.56)) - pad * 2;
    const under = plan.stack(heads, w, height * 0.14, 0.9);
    const facts = plan.stack(details, w, height * 0.3, 0.86);
    const block = title && plan.fitTitle({ w, h: height * 0.22 }, short * 0.1, 4);
    const space = short * 0.02;
    const parts = [block ? block.height + block.descent * 0.6 : 0, under.height, facts.height];
    const high = parts.filter((part) => part > 0).reduce((sum, part) => sum + part + space, -space);
    const art = { x: 0, y: 0, w: width, h: height };
    if (high <= 0) return { art, texts: [] };
    const wide = Math.max(block?.width ?? 0, under.width, facts.width);
    const card = {
      x: margin,
      y: height - margin - high - pad * 2,
      w: Math.min(w, Math.max(wide, short * 0.24)) + pad * 2,
      h: high + pad * 2,
    };
    const x = card.x + pad;
    let y = card.y + pad;
    const texts: Placed[] = [];
    if (title && block) {
      texts.push(put(title, block, { x, y, w }, 'left'));
      y += (parts[0] as number) + space;
    }
    texts.push(...under.place({ x, w, align: 'left' }, y));
    if (under.height) y += under.height + space;
    texts.push(...facts.place({ x, w, align: 'left' }, y));
    return { art, texts, card };
  },
};

/** Everything on the middle axis, the picture like a print in a passe-partout. */
const centered: Scheme = {
  id: 'centered',
  label: 'Centered',
  note: 'The picture like a print in its mount, the text on the middle axis',
  ...{ ...FREE, edges: 'This layout always keeps its margin.' },
  arrange(plan) {
    const { width, height, margin, short, title, heads, details } = plan;
    const border = Math.max(margin, short * (0.05 + (1 - plan.artShare) * 0.45));
    const w = width - border * 2;
    const under = plan.stack(heads, w, height * 0.12);
    const facts = plan.stack(details, w, height * 0.2, 0.9);
    const block = title && plan.fitTitle({ w, h: height * 0.16 }, short * 0.11, 3);
    const space = short * 0.026;
    const parts = [
      block ? block.height + block.descent * 0.9 : 0,
      under.height,
      facts.height,
    ].filter((part) => part > 0);
    const high = parts.reduce((sum, part) => sum + part, 0) + space * Math.max(0, parts.length - 1);
    const base = height - Math.max(margin, border * 0.8);
    const top = base - high;
    const texts: Placed[] = [];
    let y = top;
    if (title && block) {
      texts.push(put(title, block, { x: border, y, w }, 'center'));
      y += block.height + block.descent * 0.9 + space;
    }
    texts.push(...under.place({ x: border, w, align: 'center' }, y));
    if (under.height) y += under.height + space;
    texts.push(...facts.place({ x: border, w, align: 'center' }, y));
    const bottom = high ? top - Math.max(plan.gap, border * 0.6) : height - border;
    return { art: { x: border, y: border, w, h: bottom - border }, texts };
  },
};

/** The title reads up along the left edge, like the spine of a book. */
const spine: Scheme = {
  id: 'spine',
  label: 'Spine',
  note: 'The title reads upwards along the edge',
  ...FREE,
  arrange(plan) {
    const { width, height, margin, gap, short, title, heads, details, bleeds } = plan;
    const room = Math.max(short * 0.08, width * (1 - plan.artShare) * 0.8);
    const block = title && plan.fitTitle({ w: height - margin * 2, h: room }, width * 0.4, 2);
    const texts: Placed[] = [];
    const thick = block ? block.height + block.descent * 0.7 : 0;
    if (title && block) {
      const box = { x: margin, y: margin, w: block.height, h: height - margin * 2 };
      texts.push({ id: title.id, block, box, align: 'left', turn: 'up' });
    }
    const x = margin + (block ? thick + gap : 0);
    const inner = width - x - margin;
    const [first, second] = halves([...heads, ...details]);
    const w = (inner - gap) / 2;
    const stacks = [first, second].map((group) => plan.stack(group, w, height * 0.2));
    const high = Math.max(...stacks.map((stack) => stack.height));
    stacks.forEach((stack, i) => {
      texts.push(
        ...stack.place({ x: x + i * (w + gap), w, align: 'left' }, height - margin - high),
      );
    });
    const bottom = high ? height - margin - high - gap : bleeds ? height : height - margin;
    const art = bleeds
      ? { x, y: 0, w: width - x, h: bottom }
      : { x, y: margin, w: inner, h: bottom - margin };
    return { art, texts };
  },
};

/** One half picture, one half paper, with the title at the seam and the details far from it. */
const split: Scheme = {
  id: 'split',
  label: 'Halves',
  note: 'Half picture and half paper',
  ...{ ...FREE, artShares: [0.49, 0.95] },
  arrange(plan) {
    const { width, height, margin, gap, short, title, heads, details, bleeds } = plan;
    const share = Math.min(0.75, Math.max(0.35, plan.artShare * 0.72));
    const isWide = width > height * 1.1;
    const part: Box = isWide
      ? { x: 0, y: 0, w: width * share, h: height }
      : { x: 0, y: 0, w: width, h: height * share };
    const art = bleeds
      ? part
      : {
          ...{ x: margin, y: margin, w: part.w - margin * (isWide ? 1 : 2) },
          h: part.h - margin * (isWide ? 2 : 1),
        };
    const paper = isWide
      ? { x: part.w + gap, y: margin, w: width - part.w - gap - margin, h: height - margin * 2 }
      : { x: margin, y: part.h + gap, w: width - margin * 2, h: height - part.h - gap - margin };
    const facts = plan.stack(details, isWide ? paper.w : paper.w * 0.5, paper.h * 0.5);
    const under = plan.stack(heads, isWide ? paper.w : paper.w * 0.45, paper.h * 0.3);
    // The title may be large, and its descenders with it.
    const reserve = Math.max(facts.height, isWide ? 0 : under.height) + gap * 1.2;
    const free = paper.h - reserve - (isWide && under.height ? under.height + gap : 0);
    const block = title && plan.fitTitle({ w: paper.w, h: free * 0.8 }, short * 0.4, 4);
    const texts: Placed[] = [];
    if (title && block) texts.push(put(title, block, { ...paper }, 'left'));
    const base = paper.y + paper.h;
    if (isWide) {
      const y = paper.y + (block ? block.height + block.descent + gap * 0.6 : 0);
      texts.push(...under.place({ x: paper.x, w: paper.w, align: 'left' }, y));
      texts.push(...facts.place({ x: paper.x, w: paper.w, align: 'left' }, base - facts.height));
    } else {
      const x = heads.length ? paper.x + paper.w * 0.5 : paper.x;
      texts.push(
        ...under.place({ x: paper.x, w: paper.w * 0.45, align: 'left' }, base - under.height),
      );
      texts.push(...facts.place({ x, w: paper.w * 0.5, align: 'left' }, base - facts.height));
    }
    return { art, texts };
  },
};

/** The picture pushed into the upper right corner, with text around it in the shape of an L. */
const corner: Scheme = {
  id: 'corner',
  label: 'Corner',
  note: 'The picture in one corner, the text around it',
  ...FREE,
  arrange(plan) {
    const { width, height, margin, gap, short, title, heads, details, bleeds } = plan;
    const free = 1 - plan.artShare;
    const narrow = Math.max(short * 0.24, width * (0.12 + free * 0.7)) - margin - gap;
    const w = roomy(plan, narrow, width * 0.3);
    const left = margin + w + gap;
    const inner = width - margin * 2;
    const under = plan.stack(heads, inner, height * 0.12);
    const block =
      title && plan.fitTitle({ w: inner, h: Math.max(short * 0.1, height * free) }, short * 0.4, 3);
    const space = under.height ? short * 0.02 + (block?.descent ?? 0) * 0.9 : 0;
    const raise = under.height ? 0 : lift(block, margin);
    const base = height - margin - raise;
    const high = (block?.height ?? 0) + space + under.height;
    const texts: Placed[] = [];
    if (title && block) {
      texts.push(put(title, block, { x: margin, y: base - high, w: inner }, 'left'));
    }
    texts.push(...under.place({ x: margin, w: inner, align: 'left' }, base - under.height));
    const facts = plan.stack(details, w, height * 0.6, 0.94);
    const bottom = high ? base - high - gap * 1.1 : height - margin;
    texts.push(...facts.place({ x: margin, w, align: 'left' }, bottom - facts.height));
    const edge = bleeds ? 0 : margin;
    return {
      art: { x: left, y: edge, w: width - left - edge, h: bottom - edge },
      texts,
    };
  },
};

const bare: Scheme = {
  id: 'bare',
  label: 'Picture only',
  note: 'No text at all',
  ...{ artShares: null, usesGap: false },
  arrange: (plan) => ({ art: whole(plan), texts: [] }),
};

export const SCHEMES: readonly Scheme[] = [
  ...[foot, headline, side, plate, centered, spine, split, corner, bare],
];
export const schemeOf = (id: string): Scheme => SCHEMES.find((s) => s.id === id) ?? foot;
