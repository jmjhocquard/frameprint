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
  /** How it was arranged in the first edition, if that was different. */
  before?(plan: Plan): Arrangement;
}
export const put = (
  item: Item,
  block: Block,
  box: Omit<Box, 'h'>,
  align: Align,
  turn: TextStyle['turn'] = 'none',
): Placed => ({ id: item.id, block, box: { ...box, h: block.height }, align, turn });

/** Letters may hang into the margin, but never closer to the edge than half of it. */
export const lift = (block: Block | null, margin: number) =>
  block ? Math.max(0, block.descent - margin * 0.5) : 0;

/** Splits items over two columns so that both are about equally high. */
export function halves(items: readonly Item[]): [Item[], Item[]] {
  const middle = Math.ceil(items.length / 2);
  return [items.slice(0, middle), items.slice(middle)];
}

/**
 * The width of a narrow column beside the picture: `w`, or up to `most` if the details need more, so
 * that names are not broken in a face with wide letters.
 */
export const roomy = (plan: Plan, w: number, most: number) =>
  Math.max(w, Math.min(most, plan.stack(plan.details, most, plan.height).width * 1.001));
