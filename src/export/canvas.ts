import {
  type Box,
  center,
  type Layer,
  type Node,
  type Paint,
  type Scene,
} from '../poster/scene.ts';
import { LIVE_FONTS } from '../poster/svg.ts';

export type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** A picture, or the part of it that begins at `left` and `top` of its `width` by `height` pixels. */
export interface Picture {
  image: ImageBitmap;
  left: number;
  top: number;
  width: number;
  height: number;
}
export type Pictures = ReadonlyMap<string, Picture>;

/** A part of the finished picture, in its own pixels. */
export interface Tile {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PaintOptions {
  pictures: Pictures;
  /**
   * Pixels per unit of the scene, across and down. Both sides are whole pixels, so the two differ
   * by a trifle, without which the last row could stay empty.
   */
  scale: readonly [x: number, y: number];
  /** Units around the sheet that are painted too. */
  bleed: number;
  isTransparent: boolean;
  tile: Tile;
  /** Makes another canvas of the size of the tile, for layers that are faint as a whole. */
  makeContext: (width: number, height: number) => Context;
}

function styleOf(context: Context, fill: Paint): string | CanvasGradient {
  if (typeof fill === 'string') return fill;
  const gradient = context.createLinearGradient(...fill.from, ...fill.to);
  for (const { at, color } of fill.stops) gradient.addColorStop(at, color);
  return gradient;
}

/** Every picture that a scene shows, with the part of it that is seen, in fractions of its sides. */
export function picturesOf(scene: Scene): Map<string, Box> {
  const found = new Map<string, Box>();
  const look = (node: Node) => {
    if (node.kind === 'clip') node.nodes.forEach(look);
    if (node.kind !== 'image') return;
    const { crop } = node;
    const known = found.get(node.href) ?? crop;
    const [x, y] = [Math.min(known.x, crop.x), Math.min(known.y, crop.y)];
    const right = Math.max(known.x + known.w, crop.x + crop.w);
    const bottom = Math.max(known.y + known.h, crop.y + crop.h);
    found.set(node.href, { x, y, w: right - x, h: bottom - y });
  };
  for (const layer of scene.layers) layer.nodes.forEach(look);
  return found;
}

/**
 * Draws one tile of a scene. Tiles of the same picture fit together without a seam, because every
 * one of them is drawn on the same grid of pixels.
 */
export function paintScene(context: Context, scene: Scene, options: PaintOptions): void {
  const { pictures, scale, bleed, isTransparent, tile, makeContext } = options;
  const [across, down] = scale;
  const [dx, dy] = [bleed * across - tile.left, bleed * down - tile.top];

  const start = (target: Context) => {
    target.setTransform(across, 0, 0, down, dx, dy);
    target.imageSmoothingEnabled = true;
    target.imageSmoothingQuality = 'high';
  };

  /** Edges on whole pixels, so that neighbors meet and flat colors stay sharp. */
  const snapped = ({ x, y, w, h }: Box): Box => {
    const [left, top] = [Math.round((x + bleed) * across), Math.round((y + bleed) * down)];
    // Nothing that is meant to be seen may round to nothing.
    const right = Math.max(left + 1, Math.round((x + w + bleed) * across));
    const bottom = Math.max(top + 1, Math.round((y + h + bleed) * down));
    return {
      x: left / across - bleed,
      y: top / down - bleed,
      w: (right - left) / across,
      h: (bottom - top) / down,
    };
  };

  const draw = (target: Context, node: Node, faint: number, isStraight: boolean) => {
    const own = 'opacity' in node ? (node.opacity ?? 1) : 1;
    target.globalAlpha = faint * own;
    switch (node.kind) {
      case 'rect': {
        const { x, y, w, h } = isStraight ? snapped(node) : node;
        target.fillStyle = styleOf(target, node.fill);
        target.fillRect(x, y, w, h);
        break;
      }
      case 'path':
        target.fillStyle = styleOf(target, node.fill);
        target.fill(new Path2D(node.d));
        break;
      case 'line':
        target.strokeStyle = node.color;
        target.lineWidth = node.width;
        target.lineCap = node.round ? 'round' : 'butt';
        target.lineJoin = node.round ? 'round' : 'miter';
        target.stroke(new Path2D(node.d));
        break;
      case 'image': {
        const picture = pictures.get(node.href);
        if (!picture) throw new Error('A picture of this poster is missing.');
        const { x, y, w, h } = isStraight ? snapped(node) : node;
        const { crop } = node;
        target.drawImage(
          picture.image,
          crop.x * picture.width - picture.left,
          crop.y * picture.height - picture.top,
          crop.w * picture.width,
          crop.h * picture.height,
          ...([x, y, w, h] as const),
        );
        break;
      }
      case 'text': {
        target.save();
        target.fillStyle = node.color;
        // Firefox rounds small type sizes on a canvas, so the letters are set large and scaled.
        target.font = `100px ${LIVE_FONTS}`;
        const natural = target.measureText(node.text).width || 1;
        target.translate(node.x, node.y);
        if (node.turn) target.rotate(((node.turn === 'up' ? -1 : 1) * Math.PI) / 2);
        target.scale(node.width / natural, node.size / 100);
        target.fillText(node.text, 0, 0);
        target.restore();
        break;
      }
      case 'clip':
        target.save();
        target.clip(new Path2D(node.d));
        for (const inner of node.nodes) draw(target, inner, faint, isStraight);
        target.restore();
        break;
    }
  };

  const drawLayer = (target: Context, layer: Layer, faint: number) => {
    target.save();
    if (layer.rotation) {
      const [cx, cy] = center(layer.box);
      target.translate(cx, cy);
      target.rotate((layer.rotation * Math.PI) / 180);
      target.translate(-cx, -cy);
    }
    for (const node of layer.nodes) draw(target, node, faint, layer.rotation === 0);
    target.restore();
  };

  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
  context.clearRect(0, 0, tile.width, tile.height);
  if (!isTransparent) {
    context.fillStyle = scene.paper;
    context.fillRect(0, 0, tile.width, tile.height);
  }
  for (const layer of scene.layers) {
    // What a clip holds can overlap, so it does not count as a single shape.
    const isSingle = layer.nodes.length === 1 && layer.nodes[0]?.kind !== 'clip';
    if (layer.opacity >= 1 || isSingle) {
      start(context);
      drawLayer(context, layer, Math.min(1, layer.opacity));
      continue;
    }
    // Overlapping shapes of a faint layer must not shine through each other.
    const group = makeContext(tile.width, tile.height);
    start(group);
    drawLayer(group, layer, 1);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = layer.opacity;
    context.drawImage(group.canvas, 0, 0);
    context.globalAlpha = 1;
    group.canvas.width = 1;
  }
}
