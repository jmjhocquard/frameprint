import { type Arrangement, type Placed, type Plan, put, roomy } from './plan.ts';
import type { Box } from './scene.ts';

/* How the first edition arranged the layouts that have changed since then. Kept posters use these. */

/** The title at the head of a column beside the picture, however small it gets there. */
export function sideBefore(plan: Plan): Arrangement {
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
}

/** A label as wide as its longest line. */
export function plateBefore(plan: Plan): Arrangement {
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
}

/** The picture gives way to the text. */
export function centeredBefore(plan: Plan): Arrangement {
  const { width, height, margin, short, title, heads, details } = plan;
  const border = Math.max(margin, short * (0.05 + (1 - plan.artShare) * 0.45));
  const w = width - border * 2;
  const under = plan.stack(heads, w, height * 0.12);
  const facts = plan.stack(details, w, height * 0.2, 0.9);
  const block = title && plan.fitTitle({ w, h: height * 0.16 }, short * 0.11, 3);
  const space = short * 0.026;
  const parts = [block ? block.height + block.descent * 0.9 : 0, under.height, facts.height].filter(
    (part) => part > 0,
  );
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
}

/** The title at the head of the paper, the details in one of its corners. */
export function splitBefore(plan: Plan): Arrangement {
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
}
