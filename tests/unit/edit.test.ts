import { describe, expect, it } from 'vitest';
import { defaultDoc, type PosterDoc, type TextElement } from '../../src/doc/document.ts';
import {
  addElement,
  align,
  clearStyle,
  distribute,
  duplicate,
  elementOf,
  hasRoom,
  moveInFrontOf,
  type NewElement,
  removeElements,
  reorder,
  resetDesign,
  resetPlaces,
  setElement,
  setField,
  setIn,
  setParam,
  setPlaces,
  setStyle,
  setVoice,
  tidy,
  turnSheet,
} from '../../src/doc/edit.ts';
import { readDoc } from '../../src/doc/validate.ts';

const doc = defaultDoc('Night Ferry');
const place = { x: 0.1, y: 0.2, w: 0.3, h: 0.1 };
const order = (d: PosterDoc) => d.elements.map(({ id }) => id);

describe('changes of a document', () => {
  it('return the same document if nothing changes', () => {
    expect(setField('title', 'Night Ferry')(doc)).toBe(doc);
    expect(setIn('layout', { margin: doc.layout.margin })(doc)).toBe(doc);
    expect(setIn('format', { ...doc.format })(doc)).toBe(doc);
    expect(setVoice('text', { axes: { ...doc.type.text.axes } })(doc)).toBe(doc);
    expect(setElement('title', { opacity: 1 })(doc)).toBe(doc);
    expect(setElement('nobody', { opacity: 0 })(doc)).toBe(doc);
    expect(clearStyle('title')(doc)).toBe(doc);
  });

  it('share every part that stays', () => {
    const next = setIn('palette', { size: 5 })(doc);
    expect(next.palette.size).toBe(5);
    expect(next.selection).toBe(doc.selection);
    expect(next.elements).toBe(doc.elements);
    expect(doc.palette.size).toBe(8);
  });

  it('keep the settings of each composition apart', () => {
    const next = setParam('rings', 'core', 0.3)(setParam('barcode', 'gap', 0.2)(doc));
    expect(next.art.params).toEqual({ barcode: { gap: 0.2 }, rings: { core: 0.3 } });
    expect(setParam('rings', 'core', 0.3)(next)).toBe(next);
  });

  it('set and give back the style of one element', () => {
    const styled = setStyle('title', { size: 0.2, align: 'center' })(doc);
    const style = (d: PosterDoc) => (elementOf(d, 'title') as TextElement).style;
    expect(style(styled)).toEqual({ size: 0.2, align: 'center' });
    expect(style(clearStyle('title', ['size'])(styled))).toEqual({ align: 'center' });
    expect(style(clearStyle('title')(styled))).toEqual({});
  });
});

describe('elements', () => {
  const kinds: NewElement[] = [
    { kind: 'text', text: 'Hello' },
    { kind: 'picture', time: 12 },
    { kind: 'swatches' },
    ...(['rule', 'block', 'disc', 'frame'] as const).map(
      (figure) => ({ kind: 'figure', figure }) as const,
    ),
  ];
  it('can all be added, and the document can still be opened', () => {
    let next = doc;
    const ids = kinds.map((kind) => {
      const added = addElement(next, kind);
      next = added.doc;
      return added.id;
    });
    expect(new Set(ids).size).toBe(kinds.length);
    expect(order(next).slice(-kinds.length)).toEqual(ids);
    expect(readDoc(JSON.parse(JSON.stringify(next)))).toEqual(next);
  });

  it('are copied with a place of their own, except the artwork', () => {
    const { doc: next, ids } = duplicate(doc, ['title', 'art'], () => place);
    expect(ids).toEqual(['title-1']);
    const copy = elementOf(next, 'title-1') as TextElement;
    expect(copy.source).toBe('title');
    expect(copy.place?.x).toBeCloseTo(0.12);
    expect(duplicate(next, ['title-1'], () => null).ids).toEqual(['title-2']);
  });

  it('never copy so much or so far that the poster could not be opened again', () => {
    let next = doc;
    for (let i = 0; i < 150; i++) {
      const copy = duplicate(next, [next.elements.at(-1)?.id ?? ''], () => place);
      next = copy.doc;
    }
    expect(next.elements.at(-1)?.place?.x).toBeLessThan(3);
    expect(readDoc(JSON.parse(JSON.stringify(next)))).toEqual(next);
    const all = next.elements.map(({ id }) => id);
    expect(hasRoom(next, all.length)).toBe(false);
    // All of them or none: some without the others would be a riddle.
    expect(duplicate(next, all, () => place)).toEqual({ doc: next, ids: [] });
    expect(readDoc(JSON.parse(JSON.stringify(next)))).toEqual(next);
  });

  it('are deleted, or hidden if every poster has them, or kept if locked', () => {
    const { doc: added, id } = addElement(doc, { kind: 'swatches' });
    const next = removeElements([id, 'title', 'art'])(added);
    expect(elementOf(next, id)).toBeUndefined();
    expect(elementOf(next, 'title')?.visible).toBe(false);
    expect(elementOf(next, 'art')?.visible).toBe(false);
    const locked = setElement(id, { locked: true })(added);
    expect(removeElements([id])(locked)).toBe(locked);
  });

  it('move through the layers and stop at the ends', () => {
    expect(order(reorder('art', 'front')(doc)).at(-1)).toBe('art');
    expect(order(reorder('art', 'forward')(doc)).indexOf('art')).toBe(1);
    expect(reorder('art', 'backward')(doc)).toBe(doc);
    expect(order(reorder('facts', 'back')(doc))[0]).toBe('facts');
  });

  it('go back to the layout only if it has a place for them', () => {
    const { doc: added, id } = addElement(doc, { kind: 'swatches' });
    const moved = setPlaces([
      { id: 'title', place },
      { id, place },
    ])(added);
    const next = resetPlaces(['title', id])(moved);
    expect(elementOf(next, 'title')?.place).toBeNull();
    expect(elementOf(next, id)?.place).toEqual(place);
  });

  it('stay inside the limits of a document wherever they are dragged', () => {
    const far = setPlaces([{ id: 'title', place: { x: 99, y: -99, w: 0, h: 50 } }])(doc);
    expect(readDoc(JSON.parse(JSON.stringify(far)))).toEqual(far);
    expect(tidy({ x: 1 / 3, y: 0, w: 1, h: 1 }).x).toBe(0.33333);
  });
});

describe('align and distribute', () => {
  const placed = [
    { id: 'a', place: { x: 0.1, y: 0.1, w: 0.2, h: 0.1 } },
    { id: 'b', place: { x: 0.5, y: 0.3, w: 0.4, h: 0.2 } },
    { id: 'c', place: { x: 0.2, y: 0.8, w: 0.1, h: 0.1 } },
  ];
  it('lines several up with each other and one with the sheet', () => {
    expect(align(placed, 'left').map((p) => p.place.x)).toEqual([0.1, 0.1, 0.1]);
    for (const { place: p } of align(placed, 'right')) expect(p.x + p.w).toBeCloseTo(0.9);
    const [alone] = align(placed.slice(0, 1), 'center');
    expect(alone?.place.x).toBeCloseTo(0.4);
    expect(alone?.place.y).toBe(0.1);
  });
  it('makes the gaps equal and leaves the outer ones', () => {
    const [a, b, c] = distribute(placed, 'y').map((p) => p.place);
    expect(a?.y).toBeCloseTo(0.1);
    expect(c?.y).toBeCloseTo(0.8);
    const gap = (b?.y ?? 0) - 0.2;
    expect(gap).toBeCloseTo(0.2);
    expect((c?.y ?? 0) - (b?.y ?? 0) - 0.2).toBeCloseTo(gap);
  });
});

describe('whole posters', () => {
  it('turn, and turn back to where they were', () => {
    expect(turnSheet(doc).format).toMatchObject({ width: 700, height: 500 });
    expect(turnSheet(turnSheet(doc))).toEqual(doc);
  });
  it('are reset without losing the words, the format or the moments', () => {
    const changed = [
      setIn('art', { composition: 'rings' }),
      setIn('selection', { count: 30 }),
      setField('director', 'A. Person'),
      setIn('format', { width: 210, height: 297 }),
      setPlaces([{ id: 'title', place }]),
    ].reduce((d, change) => change(d), addElement(doc, { kind: 'swatches' }).doc);
    const next = resetDesign(defaultDoc())(changed);
    expect(next.art.composition).toBe('strata');
    expect(next.elements).toEqual(doc.elements);
    // What somebody wrote or picked is no design, and stays.
    const text = addElement(changed, { kind: 'text', text: 'With thanks' });
    const picture = addElement(text.doc, { kind: 'picture', time: 3 });
    const kept = resetDesign(defaultDoc())(picture.doc).elements;
    expect(kept.slice(doc.elements.length).map(({ id }) => id)).toEqual([text.id, picture.id]);
    expect(next.fields).toBe(changed.fields);
    expect(next.selection.count).toBe(30);
    expect(next.format.width).toBe(210);
  });
  it('go right in front of another layer, or behind them all', () => {
    const ids = order(doc);
    const [first, second, third] = ids as [string, string, string];
    expect(order(moveInFrontOf(first, third)(doc)).slice(0, 3)).toEqual([second, third, first]);
    expect(order(moveInFrontOf(third, first)(doc)).slice(0, 3)).toEqual([first, third, second]);
    expect(order(moveInFrontOf(third, null)(doc)).slice(0, 3)).toEqual([third, first, second]);
    // It is there already, or is asked to lie on itself.
    expect(moveInFrontOf(second, first)(doc)).toBe(doc);
    expect(moveInFrontOf(second, second)(doc)).toBe(doc);
  });
});
