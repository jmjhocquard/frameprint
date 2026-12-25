export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Point = readonly [x: number, y: number];

export interface Gradient {
  from: Point;
  to: Point;
  stops: readonly { at: number; color: string }[];
}
export type Paint = string | Gradient;

/**
 * What a poster is drawn with, in the units of the sheet. `d` uses the absolute commands M, L, C, Q
 * and Z only, filled by the nonzero rule, so that SVG, canvas and PDF can all draw it as it is.
 */
export type Node =
  | ({ kind: 'rect'; fill: Paint; opacity?: number } & Box)
  | { kind: 'path'; d: string; fill: Paint; opacity?: number }
  | { kind: 'line'; d: string; color: string; width: number; round?: boolean; opacity?: number }
  /** A moment of the film. `crop` is the part that shows, in fractions of the picture. */
  | ({ kind: 'image'; time: number; href: string; crop: Box; opacity?: number } & Box)
  /**
   * Letters that no bundled font has. The system draws them, `width` holds them in place. With a
   * `turn` they read up or down from their beginning at `x` and `y`.
   */
  | ({ kind: 'text'; text: string; x: number; y: number; size: number; width: number } & {
      color: string;
      turn?: 'up' | 'down';
    })
  /** Shows its nodes only inside the path. */
  | { kind: 'clip'; d: string; nodes: readonly Node[] };

/** One element of the document as it is drawn. */
export interface Layer {
  id: string;
  /** Where it is on the sheet, before it is turned around its middle. */
  box: Box;
  /** Clockwise, in degrees. */
  rotation: number;
  /** Of the layer as a whole. */
  opacity: number;
  nodes: readonly Node[];
  /** Type size as a part of the short side, for a layer of text. */
  size?: number;
  /** How the layout has set the text, so that it can stay that way when it is moved by hand. */
  align?: 'left' | 'center' | 'right';
  turn?: 'none' | 'up' | 'down';
  /** Set if the text is larger than the place it was given. */
  overflows?: boolean;
}

/** Where one sample can be pointed at. Angles run clockwise from the top, in turns from 0 to 1. */
export type Zone = { index: number } & (
  | ({ kind: 'box' } & Box)
  | {
      kind: 'ring';
      cx: number;
      cy: number;
      inner: number;
      outer: number;
      start?: number;
      end?: number;
    }
);

/** Everything that the preview and the exports need. All of them draw this and nothing else. */
export interface Scene {
  width: number;
  height: number;
  /** How far the picture goes on beyond every edge, for the printer to cut off. */
  bleed: number;
  paper: string;
  /** From the back to the front. */
  layers: readonly Layer[];
  /** In the coordinates of the artwork before it is turned. */
  zones: readonly Zone[];
}

export const center = ({ x, y, w, h }: Box): Point => [x + w / 2, y + h / 2];

export const inset = ({ x, y, w, h }: Box, by: number): Box => ({
  x: x + by,
  y: y + by,
  w: Math.max(0, w - by * 2),
  h: Math.max(0, h - by * 2),
});

/** Turns a point around another one, clockwise. */
export function turned([x, y]: Point, [cx, cy]: Point, degrees: number): Point {
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos];
}

export function isIn(zone: Zone, x: number, y: number): boolean {
  if (zone.kind === 'box') {
    return x >= zone.x && x < zone.x + zone.w && y >= zone.y && y < zone.y + zone.h;
  }
  const [dx, dy] = [x - zone.cx, y - zone.cy];
  const distance = Math.hypot(dx, dy);
  if (distance < zone.inner || distance >= zone.outer) return false;
  if (zone.start === undefined || zone.end === undefined) return true;
  const angle = (Math.atan2(dx, -dy) / (Math.PI * 2) + 1) % 1;
  return angle >= zone.start && angle < zone.end;
}

/** The sample under a point of the sheet. The zone drawn last lies on top. */
export function zoneAt(scene: Scene, x: number, y: number): Zone | null {
  const art = scene.layers.find(({ id }) => id === 'art');
  if (!art) return null;
  const [px, py] = turned([x, y], center(art.box), -art.rotation);
  return scene.zones.findLast((zone) => isIn(zone, px, py)) ?? null;
}
