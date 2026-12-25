import { type Box, center, type Layer, type Point, turned } from '../poster/scene.ts';

/** The eight handles of a box, by the directions they pull in. */
export const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
export type Handle = (typeof HANDLES)[number];

export const pullOf = (handle: Handle): Point => [
  handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0,
  handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0,
];
export const isCorner = (handle: Handle): boolean => handle.length === 2;

/** Whether a point of the sheet is on a box that is turned around its middle. */
export function isOn(box: Box, rotation: number, point: Point, reach = 0): boolean {
  const [x, y] = turned(point, center(box), -rotation);
  return (
    x >= box.x - reach &&
    x <= box.x + box.w + reach &&
    y >= box.y - reach &&
    y <= box.y + box.h + reach
  );
}

/** The smallest upright box around a turned one. */
export function boundsOf(box: Box, rotation: number): Box {
  if (rotation % 360 === 0) return box;
  const middle = center(box);
  const corners: Point[] = [
    [box.x, box.y],
    [box.x + box.w, box.y],
    [box.x + box.w, box.y + box.h],
    [box.x, box.y + box.h],
  ];
  const points = corners.map((corner) => turned(corner, middle, rotation));
  return around(points.map(([x, y]) => ({ x, y, w: 0, h: 0 })));
}

/** The smallest box around several. */
export function around(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.w));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  return { x, y, w: right - x, h: bottom - y };
}

export interface ResizeOptions {
  /** Keeps the proportions, as with a corner of a picture. */
  isEven?: boolean;
  /** Leaves the middle where it is, so that both sides move. */
  fromCenter?: boolean;
  least?: number;
}

/** Pulls a handle of a turned box by a distance on the sheet. The opposite side stays in place. */
export function resize(
  box: Box,
  rotation: number,
  handle: Handle,
  [dx, dy]: Point,
  { isEven = false, fromCenter = false, least = 8 }: ResizeOptions = {},
): Box {
  const [px, py] = pullOf(handle);
  const [lx, ly] = turned([dx, dy], [0, 0], -rotation);
  const both = fromCenter ? 2 : 1;
  let w = Math.max(least, box.w + lx * px * both);
  let h = Math.max(least, box.h + ly * py * both);
  if (isEven) {
    const by = [w / box.w, h / box.h];
    // A side handle has one say, and a corner follows whichever way it was pulled further.
    const [sx, sy] = by as [number, number];
    const scale = px === 0 ? sy : py === 0 ? sx : Math.abs(sx - 1) > Math.abs(sy - 1) ? sx : sy;
    const lowest = Math.max(least / box.w, least / box.h);
    w = box.w * Math.max(scale, lowest);
    h = box.h * Math.max(scale, lowest);
  }
  const [cx, cy] = center(box);
  const shift: Point = fromCenter ? [0, 0] : [((w - box.w) / 2) * px, ((h - box.h) / 2) * py];
  const [mx, my] = turned(shift, [0, 0], rotation);
  return { x: cx + mx - w / 2, y: cy + my - h / 2, w, h };
}

/** The angle at which a point stands from the middle of a box, clockwise from the top. */
export function angleTo(box: Box, [x, y]: Point): number {
  const [cx, cy] = center(box);
  return (Math.atan2(x - cx, cy - y) * 180) / Math.PI;
}
/** From -180 to 180, and exactly upright, level or diagonal if it is within `near` degrees. */
export function settleAngle(degrees: number, near = 3, step = 45): number {
  const turn = ((((degrees + 180) % 360) + 360) % 360) - 180;
  const nearest = Math.round(turn / step) * step;
  const settled = Math.abs(turn - nearest) <= near ? nearest : turn;
  return Math.round((settled === -180 ? 180 : settled) * 10) / 10;
}

/** Lines that boxes stick to. */
export interface Lines {
  x: readonly number[];
  y: readonly number[];
}

/** The edges and the middle of the sheet, its margins, and those of everything else on it. */
export function linesOf(
  sheet: { width: number; height: number },
  margin: number,
  others: readonly Box[],
): Lines {
  const { width, height } = sheet;
  return {
    x: [0, width / 2, width, margin, width - margin, ...others.flatMap((b) => stops(b.x, b.w))],
    y: [0, height / 2, height, margin, height - margin, ...others.flatMap((b) => stops(b.y, b.h))],
  };
}
const stops = (at: number, size: number) => [at, at + size / 2, at + size];

export interface Snapped {
  dx: number;
  dy: number;
  /** The lines that were met, to be shown while dragging. */
  guides: { x: number[]; y: number[] };
}

/** The smallest shift that brings one of `edges` onto a line, if one is close enough. */
function pull(edges: readonly number[], lines: readonly number[], reach: number) {
  let best = Number.POSITIVE_INFINITY;
  for (const edge of edges) {
    for (const line of lines) if (Math.abs(line - edge) < Math.abs(best)) best = line - edge;
  }
  const by = Math.abs(best) <= reach ? best : 0;
  const met = lines.filter((line) => edges.some((edge) => Math.abs(edge + by - line) < 0.01));
  return { by, met: [...new Set(met)] };
}

/** Moves a box, and a little further if that lines it up with something. */
export function snapMove(box: Box, [dx, dy]: Point, lines: Lines, reach: number): Snapped {
  const x = pull(stops(box.x + dx, box.w), lines.x, reach);
  const y = pull(stops(box.y + dy, box.h), lines.y, reach);
  return { dx: dx + x.by, dy: dy + y.by, guides: { x: x.met, y: y.met } };
}

/** The same for one handle of an upright box: only the edges that it pulls can stick. */
export function snapHandle(
  box: Box,
  handle: Handle,
  [dx, dy]: Point,
  lines: Lines,
  reach: number,
): Snapped {
  const [px, py] = pullOf(handle);
  const x = px ? pull([(px > 0 ? box.x + box.w : box.x) + dx], lines.x, reach) : { by: 0, met: [] };
  const y = py ? pull([(py > 0 ? box.y + box.h : box.y) + dy], lines.y, reach) : { by: 0, met: [] };
  return { dx: dx + x.by, dy: dy + y.by, guides: { x: x.met, y: y.met } };
}

/** The layers under a point, from the front to the back. */
export const layersAt = (layers: readonly Layer[], point: Point, reach = 0): Layer[] =>
  layers.filter((layer) => isOn(layer.box, layer.rotation, point, reach)).reverse();

/** The box between two corners, whichever way it was drawn. */
export const between = ([ax, ay]: Point, [bx, by]: Point): Box => ({
  ...{ x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(ax - bx), h: Math.abs(ay - by) },
});

/**
 * The layers that a frame drawn from `start` touches. Whatever lies under its first corner is the
 * ground that it is drawn on, such as the artwork, and is not meant.
 */
export const layersIn = (layers: readonly Layer[], frame: Box, start: Point): Layer[] =>
  layers.filter((layer) => {
    if (isOn(layer.box, layer.rotation, start, 0)) return false;
    const { x, y, w, h } = boundsOf(layer.box, layer.rotation);
    return x < frame.x + frame.w && x + w > frame.x && y < frame.y + frame.h && y + h > frame.y;
  });

/* The view of the sheet */

/** Pixels of the window for one unit of the sheet, and where the sheet's corner is. */
export interface View {
  scale: number;
  x: number;
  y: number;
}
export interface Area {
  width: number;
  height: number;
}

export function fitView(sheet: Area, room: Area, padding: number): View {
  const scale = Math.max(
    0.001,
    Math.min((room.width - padding * 2) / sheet.width, (room.height - padding * 2) / sheet.height),
  );
  return {
    scale,
    x: (room.width - sheet.width * scale) / 2,
    y: (room.height - sheet.height * scale) / 2,
  };
}

/** Zooms so that the point of the sheet under `at` stays under it. */
export function zoomAt(view: View, scale: number, [x, y]: Point): View {
  const by = scale / view.scale;
  return { scale, x: x - (x - view.x) * by, y: y - (y - view.y) * by };
}

/** Keeps the sheet in reach: centered if it fits, and otherwise never out of sight. */
export function holdView(view: View, sheet: Area, room: Area, padding: number): View {
  const hold = (at: number, size: number, length: number) => {
    const spare = length - size;
    if (spare >= padding * 2) return spare / 2;
    return Math.min(padding, Math.max(length - size - padding, at));
  };
  return {
    scale: view.scale,
    x: hold(view.x, sheet.width * view.scale, room.width),
    y: hold(view.y, sheet.height * view.scale, room.height),
  };
}
