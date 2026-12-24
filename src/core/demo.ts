import { parseHex, type Rgb } from './color.ts';

type Shot = 'sea' | 'shore' | 'corridor' | 'curtain' | 'porthole';

interface DemoScene {
  /** End of the scene as a fraction of the running time. */
  until: number;
  shots: readonly Shot[];
  /** Colors far from the light, near it, and of the light itself, at both ends of the scene. */
  from: readonly [far: string, near: string, light: string];
  to: readonly [far: string, near: string, light: string];
}

export const DEMO_TITLE = 'Low Light Ferry';
export const DEMO_DURATION = 96;
export const DEMO_WIDTH = 256;
export const DEMO_HEIGHT = 144;

/** An invented crossing from night to house lights. No film was sampled. */
const SCENES: readonly DemoScene[] = [
  {
    until: 0.16,
    shots: ['sea', 'shore', 'sea'],
    from: ['#060b18', '#12304f', '#f0b24a'],
    to: ['#0d2036', '#2f6d95', '#f6c56a'],
  },
  {
    until: 0.27,
    shots: ['corridor', 'curtain', 'corridor'],
    from: ['#1a0504', '#8e1f10', '#ffb45c'],
    to: ['#330a05', '#d9481a', '#ffd98a'],
  },
  {
    until: 0.42,
    shots: ['shore', 'porthole', 'shore'],
    from: ['#10211b', '#41654a', '#cfd8a2'],
    to: ['#2c4a39', '#9dbb78', '#f3efc9'],
  },
  {
    until: 0.56,
    shots: ['curtain', 'corridor', 'curtain'],
    from: ['#33101f', '#a83f5c', '#f3a99b'],
    to: ['#6b2540', '#e58a92', '#fbdcc9'],
  },
  {
    until: 0.75,
    shots: ['sea', 'porthole', 'sea', 'shore'],
    from: ['#083449', '#23828c', '#d9ead9'],
    to: ['#14667a', '#8fcdc4', '#fbf6df'],
  },
  {
    until: 0.9,
    shots: ['sea', 'shore', 'sea'],
    from: ['#a84d16', '#eb9a35', '#fff0b8'],
    to: ['#d98a2b', '#f6d572', '#fffbe2'],
  },
  {
    until: 1,
    shots: ['shore', 'curtain', 'sea'],
    from: ['#2b2444', '#77618f', '#f0705a'],
    to: ['#050409', '#1c1428', '#b8402f'],
  },
];

/** Deterministic 0–1 noise, so the demo is identical on every load. */
function noise(seed: number): number {
  let h = Math.imul(Math.round(seed) ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

/** Noise with smooth steps between whole numbers. */
function wave(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const a = noise(i + seed * 977);
  return a + (noise(i + 1 + seed * 977) - a) * f * f * (3 - 2 * f);
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Where a point of the shot sits between far color (0), near color (1) and light (2).
 * `x` runs from 0 to the frame's proportion, `y` from 0 at the top to 1.
 */
function light(shot: Shot, x: number, y: number, wide: number, p: number, seed: number): number {
  const cx = wide * (0.2 + 0.6 * noise(seed + 1));
  switch (shot) {
    case 'sea': {
      const horizon = 0.52 + 0.2 * noise(seed + 2);
      const cy = horizon - 0.34 + 0.22 * p;
      const radius = 0.07 + 0.07 * noise(seed + 3);
      // A ferry crosses the horizon: hull, cabin, funnel and a row of lit windows.
      const bow = wide * (0.08 + 0.62 * p);
      const [u, v] = [(x - bow) / 0.42, (horizon + 0.035 - y) / 0.1];
      if (u > 0 && u < 1 && v > 0) {
        const hull = v < 0.45 && u > 0.1 - v * 0.2;
        const cabin = v < 0.95 && u > 0.2 && u < 0.82;
        const funnel = v < 1.5 && u > 0.58 && u < 0.68;
        if (cabin && v > 0.58 && v < 0.74 && (u * 26) % 1 < 0.55) return 1.9;
        if (hull || cabin || funnel) return 0.02;
      }
      if (y < horizon) {
        const d = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2) / radius;
        if (d < 1) return 2;
        const cloud = wave(y * 13 + x * 0.6, seed + 4) * 0.22;
        return clamp((y / horizon) ** 1.6 * 0.95 + cloud) + 0.65 / (d * d);
      }
      const depth = (y - horizon) / (1 - horizon);
      const ripple = wave(y * 70, seed + 5 + Math.floor(p * 8));
      const glint = Math.abs(x - cx) < radius * (0.5 + depth * 1.6) * (0.35 + ripple) ? 0.75 : 0;
      return clamp(0.8 - depth * 0.75 + ripple * 0.16) + glint;
    }
    case 'shore': {
      // Three ridges in haze, the nearest one darkest.
      for (let ridge = 0; ridge < 3; ridge++) {
        const line = 0.78 - ridge * 0.15 - 0.2 * wave(x * (1.6 + ridge) + p * 0.5, seed + ridge);
        if (y > line) return 0.02 + ridge * 0.3 + clamp(y - line) * 0.35;
      }
      const glow = 1 - Math.sqrt((x - cx) ** 2 + (y - 0.45) ** 2);
      return 0.75 + clamp(glow) * 1.1;
    }
    case 'corridor': {
      const depth = Math.max(Math.abs(x - wide / 2) / (wide / 2), Math.abs(y - 0.46) / 0.54);
      if (depth < 0.16) return 2;
      const near = Math.log2(depth) * 2.2 + p * 2;
      const lamp = near - Math.floor(near) < 0.2 ? 0.55 : 0;
      return clamp(1.15 - depth) + lamp * (1.15 - depth);
    }
    case 'curtain': {
      const fold = wave(x * 9 + p * 0.6, seed) * 0.7 + wave(x * 23, seed + 9) * 0.3;
      const beam = 1 - Math.abs(x - cx - y * 0.25) / 0.5;
      return fold * (1.05 - y * 0.45) + clamp(beam) * fold * 0.95;
    }
    case 'porthole': {
      const d = Math.sqrt((x - wide * (0.36 + 0.28 * p)) ** 2 + (y - 0.5) ** 2) / 0.36;
      if (d > 1.13) return 0.1 + 0.12 * wave(x * 3, seed);
      if (d > 1) return 0.55;
      return 1.05 + clamp(1 - y) * 0.9 - (y > 0.58 ? 0.55 : 0);
    }
  }
}

/**
 * Draws one synthetic frame of an invented film: simple shapes lit in three colors.
 * It returns ordinary RGBA pixels, which go through the same analysis as a video frame.
 */
export function drawDemoFrame(time: number, width: number, height: number): Uint8ClampedArray {
  const t = Math.min(1, Math.max(0, time / DEMO_DURATION));
  const found = SCENES.findIndex((scene) => t < scene.until);
  const index = found < 0 ? SCENES.length - 1 : found;
  const scene = SCENES[index] as DemoScene;
  const start = index === 0 ? 0 : (SCENES[index - 1] as DemoScene).until;
  const progress = clamp((t - start) / (scene.until - start));
  const place = Math.min(progress, 0.999999) * scene.shots.length;
  const shot = Math.floor(place);
  const kind = scene.shots[shot] as Shot;
  const seed = index * 37 + shot * 11;

  const [far, near, lit] = [0, 1, 2].map((k) => {
    const [a, b] = [scene.from[k], scene.to[k]].map((hex) => parseHex(hex as string) as Rgb);
    return (a as Rgb).map((v, i) => v + (((b as Rgb)[i] as number) - v) * progress);
  }) as [number[], number[], number[]];

  const data = new Uint8ClampedArray(width * height * 4);
  const wide = width / height;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      const v = light(kind, (x + 0.5) / height, (y + 0.5) / height, wide, place - shot, seed);
      const level = Math.min(2, Math.max(0, v));
      const [a, b, mix] = level < 1 ? [far, near, level] : [near, lit, level - 1];
      data[i] = (a[0] as number) + ((b[0] as number) - (a[0] as number)) * mix;
      data[i + 1] = (a[1] as number) + ((b[1] as number) - (a[1] as number)) * mix;
      data[i + 2] = (a[2] as number) + ((b[2] as number) - (a[2] as number)) * mix;
      data[i + 3] = 255;
    }
  }
  return data;
}
