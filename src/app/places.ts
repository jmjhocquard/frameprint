import type { Element, Place, TextElement } from '../doc/document.ts';
import { elementOf, mapElements, patch, tidy } from '../doc/edit.ts';
import type { Area } from '../editor/geometry.ts';
import type { Box, Layer } from '../poster/scene.ts';
import { docOf } from '../state/studio.ts';
import { poster as posterView, studio } from './context.ts';

export const asPlace = (box: Box, { width, height }: Area): Place =>
  tidy({ x: box.x / width, y: box.y / height, w: box.w / width, h: box.h / height });

/**
 * Takes elements out of the hands of the layout and puts them at new boxes. A text keeps the size
 * and the alignment that the layout had given it, or it would jump.
 */
export function placeElements(
  boxes: ReadonlyMap<string, Box>,
  layers: ReadonlyMap<string, Layer>,
  sheet: Area,
  scaleText = 1,
) {
  return mapElements([...boxes.keys()], (element) => {
    const place = asPlace(boxes.get(element.id) as Box, sheet);
    if (element.kind !== 'text') return patch(element as Element, { place });
    const layer = layers.get(element.id);
    const { style } = element;
    // Text without a size of its own fills its box, so the box alone makes it larger.
    const isFitted = element.place !== null && !style.size;
    const size = isFitted ? null : (layer?.size ?? 0.03) * scaleText;
    const usual = element.place
      ? {}
      : { align: layer?.align ?? 'left', turn: layer?.turn ?? 'none' };
    const next: TextElement['style'] = {
      ...{ ...usual, ...style },
      ...(size !== null && { size: Math.min(1.4, Math.max(0.003, Number(size.toFixed(5)))) }),
    };
    return patch(element as TextElement, { place, style: next });
  });
}

/** Moves the selected elements by a distance on the sheet, for the arrow keys. */
export function nudge(dx: number, dy: number) {
  const scene = posterView.get()?.scene;
  if (!scene) return;
  const { selected } = studio.getState();
  const doc = docOf(studio.getState());
  const layers = new Map(scene.layers.map((layer) => [layer.id, layer]));
  const boxes = new Map(
    selected.flatMap((id): [string, Box][] => {
      const box = layers.get(id)?.box;
      return box && !elementOf(doc, id)?.locked
        ? [[id, { ...box, x: box.x + dx, y: box.y + dy }]]
        : [];
    }),
  );
  if (boxes.size > 0) studio.edit('Move', placeElements(boxes, layers, scene), 'nudge');
}

/** Where elements are now, whoever has put them there. */
export function placesNow(ids: readonly string[]): { id: string; place: Place }[] {
  const scene = posterView.get()?.scene;
  if (!scene) return [];
  return scene.layers
    .filter(({ id }) => ids.includes(id))
    .map(({ id, box }) => ({ id, place: asPlace(box, scene) }));
}
/** Puts elements at places that were worked out from `placesNow`. Changes with one key are joined. */
export function movePlaces(
  label: string,
  placed: readonly { id: string; place: Place }[],
  joins: string | null = null,
) {
  const scene = posterView.get()?.scene;
  if (!scene) return;
  const { width, height } = scene;
  const boxes = new Map(
    placed.map(({ id, place: { x, y, w, h } }) => [
      id,
      { x: x * width, y: y * height, w: w * width, h: h * height },
    ]),
  );
  const layers = new Map(scene.layers.map((layer) => [layer.id, layer]));
  studio.edit(label, placeElements(boxes, layers, scene), joins);
}
