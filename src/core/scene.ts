export type FontRole = 'title' | 'credits';
/** Text metrics, in the same unit as `size`. */
export interface Measure {
  /** The advance width of `text`. */
  (text: string, font: FontRole, size: number): number;
  /** The empty space between the start of `text` and the ink of its first letter. */
  bearing(text: string, font: FontRole, size: number): number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** A color, or a top-to-bottom gradient with evenly spaced colors. */
export type Fill = string | readonly string[];

export type Shape =
  | ({ kind: 'rect'; fill: Fill } & Box)
  /** `d` uses absolute SVG path commands, which canvas reads through `Path2D`. */
  | { kind: 'path'; d: string; fill: string }
  | ({ kind: 'image'; href: string } & Box);

export interface TextRun {
  x: number;
  /** Alphabetic baseline. */
  y: number;
  text: string;
  font: FontRole;
  size: number;
  fill: string;
  /** How far it runs, which holds the line in place where its font is missing. */
  width: number;
}

/** Where one sample can be pointed at, and what is outlined when it is marked. */
export type Zone = { index: number } & (
  | ({ kind: 'box' } & Box)
  | { kind: 'ring'; cx: number; cy: number; inner: number; outer: number }
);

/** Everything a renderer needs, in output pixels. Preview, SVG and PNG all draw this. */
export interface Scene {
  width: number;
  height: number;
  background: string;
  shapes: Shape[];
  texts: TextRun[];
  zones: Zone[];
}

/** The zone under a point in poster coordinates, if any. */
export function zoneAt(scene: Scene, x: number, y: number): Zone | null {
  return (
    scene.zones.find((zone) => {
      if (zone.kind === 'box') {
        return x >= zone.x && x < zone.x + zone.w && y >= zone.y && y < zone.y + zone.h;
      }
      const distance = Math.hypot(x - zone.cx, y - zone.cy);
      return distance >= zone.inner && distance < zone.outer;
    }) ?? null
  );
}
