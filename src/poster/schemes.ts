import { centeredBefore, plateBefore, sideBefore, splitBefore } from './before.ts';
import {
  type Arrangement,
  halves,
  lift,
  type Placed,
  type Plan,
  put,
  roomy,
  type Scheme,
} from './plan.ts';
import type { Box } from './scene.ts';

export type { Scheme } from './plan.ts';

const FREE = { artShares: [0.3, 0.95], usesGap: true } as const;

/** The box for the picture above a line, to the edges or inside the margins. */
const above = ({ width, margin, bleeds, gap }: Plan, top: number): Box =>
  bleeds
    ? { x: 0, y: 0, w: width, h: top - gap }
    : { x: margin, y: margin, w: width - margin * 2, h: top - gap - margin };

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
    const least = short * (plan.edition === 1 ? 0.075 : 0.085);
    const most = Math.max(least, room - under.height - short * 0.018);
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
    const usual = title && plan.fitTitle({ w: inner, h: room * 0.95 }, height * 0.5, 3);
    // A short title in narrow letters would leave half the width empty, so it may be higher.
    const isShort =
      plan.edition > 1 && usual && usual.lines.length === 1 && usual.width < inner * 0.9;
    const block = isShort ? plan.fitTitle({ w: inner, h: room * 1.5 }, height * 0.5, 1) : usual;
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
    const level = title && plan.fitTitle({ w, h: room }, short * 0.2, 6);
    // A long word in a narrow column gets tiny. Turned, it has the whole height of the sheet.
    const turned =
      title && level && level.size < short * 0.09
        ? plan.fitTitle({ w: room, h: w }, short * 0.24, 2)
        : null;
    const texts: Placed[] = [];
    if (title && turned) {
      const box = { x: margin, y: margin, w: turned.height, h: room };
      texts.push({ id: title.id, block: turned, box, align: 'right', turn: 'up' });
    } else if (title && level) {
      texts.push(put(title, level, { x: margin, y: margin, w }, 'left'));
    }
    const base = height - margin - facts.height;
    const below = turned
      ? base - gap - under.height
      : margin + (level ? level.height + level.descent + space : 0);
    texts.push(...under.place({ x: margin, w, align: 'left' }, below));
    texts.push(...facts.place({ x: margin, w, align: 'left' }, base));
    const art = bleeds
      ? { x: column, y: 0, w: width - column, h: height }
      : { x: column, y: margin, w: width - column - margin, h: height - margin * 2 };
    return { art, texts };
  },
  before: sideBefore,
};

/** The picture over the whole sheet, and the text on a label of paper, so that it can be read. */
const plate: Scheme = {
  id: 'plate',
  label: 'Label',
  note: 'The picture fills the sheet, the text stands on a paper label',
  ...{ artShares: null, usesGap: false, edges: 'This layout always fills the sheet.' },
  arrange(plan) {
    const { width, height, margin, short, title, heads, details } = plan;
    const pad = short * 0.036;
    const most = Math.min(width - margin * 2, short * (width > height ? 0.62 : 0.56)) - pad * 2;
    const block = title && plan.fitTitle({ w: most, h: height * 0.22 }, short * 0.1, 4);
    // The title says how wide the label is, and longer lines are broken.
    const w = Math.min(most, Math.max(block?.width ?? 0, short * 0.27) * 1.002);
    const under = plan.stack(heads, w, height * 0.14, 0.9);
    const facts = plan.stack(details, w, height * 0.3, 0.9);
    const space = short * 0.026;
    const parts = [block ? block.height + block.descent * 0.6 : 0, under.height, facts.height];
    const high = parts.filter((part) => part > 0).reduce((sum, part) => sum + part + space, -space);
    const art = { x: 0, y: 0, w: width, h: height };
    if (high <= 0) return { art, texts: [] };
    const card = {
      ...{ x: margin, y: height - margin - high - pad * 2 },
      ...{ w: w + pad * 2, h: high + pad * 2 },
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
  before: plateBefore,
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
    const space = short * 0.036;
    const parts = [
      block ? block.height + block.descent * 0.9 : 0,
      under.height,
      facts.height,
    ].filter((part) => part > 0);
    const high = parts.reduce((sum, part) => sum + part, 0) + space * Math.max(0, parts.length - 1);
    if (high === 0) return { art: { x: border, y: border, w, h: height - border * 2 }, texts: [] };
    // The picture keeps its size, whether the title has one line or two. What is left over stands
    // two parts above the text and three below it.
    const foot = Math.max(height * (0.13 + (1 - plan.artShare) * 0.6), high + border * 1.1);
    const top = height - foot + (foot - high) * 0.4;
    const texts: Placed[] = [];
    let y = top;
    if (title && block) {
      texts.push(put(title, block, { x: border, y, w }, 'center'));
      y += block.height + block.descent * 0.9 + space;
    }
    texts.push(...under.place({ x: border, w, align: 'center' }, y));
    if (under.height) y += under.height + space;
    texts.push(...facts.place({ x: border, w, align: 'center' }, y));
    return { art: { x: border, y: border, w, h: height - foot - border }, texts };
  },
  before: centeredBefore,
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
    const texts: Placed[] = [];
    const base = paper.y + paper.h;
    if (isWide) {
      const facts = plan.stack(details, paper.w, paper.h * 0.5);
      const under = plan.stack(heads, paper.w, paper.h * 0.3);
      // The title may be large, and its descenders with it.
      const free = paper.h - facts.height - gap * 1.2 - (under.height ? under.height + gap : 0);
      const block = title && plan.fitTitle({ w: paper.w, h: free * 0.8 }, short * 0.4, 4);
      if (title && block) texts.push(put(title, block, { ...paper }, 'left'));
      const y = paper.y + (block ? block.height + block.descent + gap * 0.6 : 0);
      texts.push(...under.place({ x: paper.x, w: paper.w, align: 'left' }, y));
      texts.push(...facts.place({ x: paper.x, w: paper.w, align: 'left' }, base - facts.height));
      return { art, texts };
    }
    // Title and details stand on the same last line, at both ends of the paper.
    const facts = plan.stack([...heads, ...details], paper.w * (title ? 0.42 : 1), paper.h);
    const own = Math.min(facts.width, paper.w);
    const room = facts.height ? paper.w - own - gap * 1.6 : paper.w;
    const block = title && plan.fitTitle({ w: room, h: paper.h }, short * 0.4, 4);
    const raise = lift(block, margin);
    if (title && block) {
      const y = base - raise - block.height;
      texts.push(put(title, block, { x: paper.x, y, w: room }, 'left'));
    }
    const x = title ? paper.x + paper.w - own : paper.x;
    texts.push(...facts.place({ x, w: own, align: 'left' }, base - raise - facts.height));
    // With a lot to say about the film, the picture gives way.
    const high = Math.max(facts.height, block?.height ?? 0) + raise;
    return { art: { ...art, h: art.h - Math.max(0, high - paper.h) }, texts };
  },
  before: splitBefore,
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

/** Places everything on the sheet, for a poster of the edition that the plan names. */
export function arrange(id: string, plan: Plan): Arrangement {
  const scheme = schemeOf(id);
  return plan.edition === 1 && scheme.before ? scheme.before(plan) : scheme.arrange(plan);
}
