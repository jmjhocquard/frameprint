import {
  artElement,
  type Element,
  FIELDS,
  type FigureElement,
  type FilmFields,
  fieldElement,
  type Param,
  type Place,
  type PosterDoc,
  type TextElement,
  type TextStyle,
  type Voice,
} from './document.ts';
import { LIMITS } from './validate.ts';

/**
 * Changes of a document. Each returns a new one and shares every part that stays the same. If
 * nothing changes the same document comes back, so that no empty step gets into the history.
 */
type Edit = (doc: PosterDoc) => PosterDoc;

const same = (a: unknown, b: unknown): boolean =>
  Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b);

/** Sets fields of an object, or returns the same one if they have these values already. */
export function patch<T extends object>(target: T, change: Partial<T>): T {
  const keys = Object.keys(change) as (keyof T)[];
  return keys.every((key) => same(target[key], change[key])) ? target : { ...target, ...change };
}

type Section = 'format' | 'selection' | 'palette' | 'art' | 'layout' | 'fields';
export const setIn =
  <K extends Section>(section: K, change: Partial<PosterDoc[K]>): Edit =>
  (doc) =>
    patch(doc, { [section]: patch(doc[section], change) } as Partial<PosterDoc>);

export const setPaper =
  (paper: string): Edit =>
  (doc) =>
    patch(doc, { paper });

export const setField = (field: keyof FilmFields, value: string): Edit =>
  setIn('fields', { [field]: value });

export const setVoice =
  (which: 'display' | 'text', change: Partial<Voice>): Edit =>
  (doc) =>
    patch(doc, { type: patch(doc.type, { [which]: patch(doc.type[which], change) }) });

export const setParam =
  (composition: string, id: string, value: Param): Edit =>
  (doc) => {
    const own = doc.art.params[composition] ?? {};
    if (own[id] === value) return doc;
    const params = { ...doc.art.params, [composition]: { ...own, [id]: value } };
    return { ...doc, art: { ...doc.art, params } };
  };

export const resetParams =
  (composition: string): Edit =>
  (doc) => {
    if (!doc.art.params[composition]) return doc;
    const { [composition]: _, ...params } = doc.art.params;
    return { ...doc, art: { ...doc.art, params } };
  };

/* Elements */

export const elementOf = (doc: PosterDoc, id: string): Element | undefined =>
  doc.elements.find((element) => element.id === id);

/** Changes the elements with the given ids. */
export const mapElements =
  (ids: readonly string[], change: (element: Element) => Element): Edit =>
  (doc) => {
    const elements = doc.elements.map((e) => (ids.includes(e.id) ? change(e) : e));
    return elements.every((e, i) => e === doc.elements[i]) ? doc : { ...doc, elements };
  };

export const setElement = <T extends Element>(id: string, change: Partial<T>): Edit =>
  mapElements([id], (element) => patch(element as T, change));

export const setStyle = (id: string, change: Partial<TextStyle>): Edit =>
  mapElements([id], (element) =>
    element.kind === 'text' ? patch(element, { style: { ...element.style, ...change } }) : element,
  );

/** Gives settings of an element back to its voice and its layout. */
export const clearStyle = (id: string, keys?: readonly (keyof TextStyle)[]): Edit =>
  mapElements([id], (element) => {
    if (element.kind !== 'text') return element;
    const style = Object.fromEntries(
      Object.entries(element.style).filter(([key]) => keys && !keys.includes(key as never)),
    );
    return patch(element, { style });
  });

/** Element ids are short and never used twice in a document. */
function freshId(doc: PosterDoc, stem: string): string {
  const taken = new Set(doc.elements.map(({ id }) => id));
  for (let n = 1; ; n++) if (!taken.has(`${stem}-${n}`)) return `${stem}-${n}`;
}

const newCommon = { visible: true, locked: false, rotation: 0, opacity: 1 } as const;
const spot = (w: number, h: number): Place => ({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });

export type NewElement =
  | { kind: 'text'; text: string }
  | { kind: 'picture'; time: number }
  | { kind: 'swatches' }
  | { kind: 'figure'; figure: FigureElement['figure'] };

/** Whether more elements fit into a poster that can still be stored and opened again. */
export const hasRoom = (doc: PosterDoc, more = 1): boolean =>
  doc.elements.length + more <= LIMITS.elements;

/** Adds an element in front of the others and returns its id with the new document. */
export function addElement(doc: PosterDoc, what: NewElement): { doc: PosterDoc; id: string } {
  const id = freshId(doc, what.kind === 'figure' ? what.figure : what.kind);
  const make = (): Element => {
    switch (what.kind) {
      case 'text':
        return {
          ...{ ...newCommon, id, kind: 'text', source: 'free', text: what.text },
          ...{ style: { size: 0.04, align: 'center' }, place: spot(0.6, 0.08) },
        } as TextElement;
      case 'picture':
        return {
          ...{ ...newCommon, id, kind: 'picture', time: what.time },
          ...{ focus: [0.5, 0.5], zoom: 1, place: spot(0.5, 0.22) },
        };
      case 'swatches':
        return {
          ...{ ...newCommon, id, kind: 'swatches', direction: 'across', labels: false },
          place: spot(0.6, 0.05),
        };
      case 'figure': {
        const place = { rule: spot(0.5, 0.01), block: spot(0.3, 0.2) }[what.figure as 'rule'];
        return {
          ...{ ...newCommon, id, kind: 'figure', figure: what.figure, color: 'ink' },
          ...{ stroke: 0.004, place: place ?? spot(0.3, 0.3) },
        };
      }
    }
  };
  return { doc: { ...doc, elements: [...doc.elements, make()] }, id };
}

/**
 * Copies elements a little further down and to the right. The artwork is there only once. If there is
 * no room for all of them, none is copied.
 */
export function duplicate(
  doc: PosterDoc,
  ids: readonly string[],
  placeOf: (id: string) => Place | null,
): { doc: PosterDoc; ids: string[] } {
  let next = doc;
  const made: string[] = [];
  const sources = doc.elements.filter(({ id, kind }) => ids.includes(id) && kind !== 'art');
  if (!hasRoom(doc, sources.length)) return { doc, ids: [] };
  for (const source of sources) {
    const id = freshId(next, source.id.replace(/-\d+$/, ''));
    const place = source.place ?? placeOf(source.id) ?? spot(0.3, 0.1);
    const copy = { ...source, id, locked: false };
    const moved = { ...copy, place: tidy({ ...place, x: place.x + 0.02, y: place.y + 0.02 }) };
    next = { ...next, elements: [...next.elements, moved as Element] };
    made.push(id);
  }
  return { doc: next, ids: made };
}

/** Parts that belong to every poster are hidden instead, so they can be brought back. */
export const isBuiltIn = (element: Element): boolean =>
  element.kind === 'art' || (element.kind === 'text' && element.id === element.source);

export const removeElements =
  (ids: readonly string[]): Edit =>
  (doc) => {
    const chosen = doc.elements.filter(({ id, locked }) => ids.includes(id) && !locked);
    if (chosen.length === 0) return doc;
    const gone = new Set(chosen.filter((e) => !isBuiltIn(e)).map(({ id }) => id));
    const hidden = new Set(chosen.filter((e) => isBuiltIn(e)).map(({ id }) => id));
    return {
      ...doc,
      elements: doc.elements
        .filter(({ id }) => !gone.has(id))
        .map((e) => (hidden.has(e.id) ? { ...e, visible: false } : e)),
    };
  };

export type Shift = 'front' | 'forward' | 'backward' | 'back';
export const reorder =
  (id: string, shift: Shift): Edit =>
  (doc) => {
    const from = doc.elements.findIndex((e) => e.id === id);
    if (from < 0) return doc;
    const last = doc.elements.length - 1;
    const to = { front: last, forward: Math.min(last, from + 1), backward: Math.max(0, from - 1) };
    return moveTo(id, shift === 'back' ? 0 : to[shift])(doc);
  };

/** Puts an element at a place in the order, counted from the back. */
export const moveTo =
  (id: string, to: number): Edit =>
  (doc) => {
    const from = doc.elements.findIndex((e) => e.id === id);
    const target = Math.min(doc.elements.length - 1, Math.max(0, to));
    if (from < 0 || from === target) return doc;
    const elements = [...doc.elements];
    elements.splice(target, 0, ...elements.splice(from, 1));
    return { ...doc, elements };
  };

/**
 * Puts an element right in front of another one, or behind everything with `null`. What is not in
 * the list that is being sorted keeps to its neighbor behind it.
 */
export const moveInFrontOf =
  (id: string, other: string | null): Edit =>
  (doc) => {
    if (id === other) return doc;
    const rest = doc.elements.filter((e) => e.id !== id);
    return moveTo(id, other === null ? 0 : rest.findIndex((e) => e.id === other) + 1)(doc);
  };

/** Gives elements back to the layout: where they stand, how large they are and which way up. */
export const resetPlaces =
  (ids: readonly string[]): Edit =>
  (doc) =>
    mapElements(ids, (element) => {
      const isPlaced = isBuiltIn(element);
      return patch(element, { rotation: 0, ...(isPlaced && { place: null }) } as Partial<Element>);
    })(doc);

/**
 * Everything as a new poster has it, except the words, the film and what was picked from it. Texts and
 * pictures that were added are words and picks too.
 */
export const resetDesign =
  (fresh: PosterDoc): Edit =>
  (doc) => ({
    ...fresh,
    ...{ format: doc.format, fields: doc.fields, selection: doc.selection },
    elements: [
      ...[artElement(), ...FIELDS.map(fieldElement), fieldElement('facts')],
      ...doc.elements.filter((e) => !isBuiltIn(e) && (e.kind === 'text' || e.kind === 'picture')),
    ],
  });

/* Places */

export interface Placed {
  id: string;
  place: Place;
}

export const setPlaces =
  (placed: readonly Placed[]): Edit =>
  (doc) =>
    placed.reduce((next, { id, place }) => setElement(id, { place: tidy(place) })(next), doc);

const LEAST = 0.004;
const round = (value: number) => Math.round(value * 1e5) / 1e5;
/** Inside the limits of a document, so that every edit can be saved and opened again. */
export const tidy = ({ x, y, w, h }: Place): Place => ({
  x: round(Math.min(2.9, Math.max(-1.9, x))),
  y: round(Math.min(2.9, Math.max(-1.9, y))),
  w: round(Math.min(3.9, Math.max(LEAST, w))),
  h: round(Math.min(3.9, Math.max(LEAST, h))),
});

export type Edge = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/** Lines elements up with each other, or a single one with the sheet. */
export function align(placed: readonly Placed[], edge: Edge): Placed[] {
  const isAlone = placed.length === 1;
  const isAcross = edge === 'left' || edge === 'center' || edge === 'right';
  const [at, size] = isAcross ? (['x', 'w'] as const) : (['y', 'h'] as const);
  const from = isAlone ? 0 : Math.min(...placed.map(({ place }) => place[at]));
  const to = isAlone ? 1 : Math.max(...placed.map(({ place }) => place[at] + place[size]));
  const part = { left: 0, top: 0, center: 0.5, middle: 0.5, right: 1, bottom: 1 }[edge];
  return placed.map(({ id, place }) => ({
    id,
    place: { ...place, [at]: from + (to - from - place[size]) * part },
  }));
}

/** Makes the gaps between three or more elements equal. The outer ones stay where they are. */
export function distribute(placed: readonly Placed[], axis: 'x' | 'y'): Placed[] {
  if (placed.length < 3) return [...placed];
  const size = axis === 'x' ? 'w' : 'h';
  const sorted = placed.toSorted((a, b) => a.place[axis] - b.place[axis]);
  const [first, last] = [sorted[0] as Placed, sorted.at(-1) as Placed];
  const length = last.place[axis] + last.place[size] - first.place[axis];
  const gap =
    (length - sorted.reduce((sum, { place }) => sum + place[size], 0)) / (sorted.length - 1);
  let at = first.place[axis];
  return sorted.map(({ id, place }) => {
    const moved = { id, place: { ...place, [axis]: at } };
    at += place[size] + gap;
    return moved;
  });
}

/** Turns the sheet or changes its size. Elements keep their parts of it, so nothing jumps. */
export const turnSheet: Edit = (doc) =>
  setIn('format', { width: doc.format.height, height: doc.format.width })(doc);
