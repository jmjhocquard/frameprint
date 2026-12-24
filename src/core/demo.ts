import { linearToSrgbByte, parseHex, type Rgb, SRGB_TO_LINEAR } from './color.ts';

interface DemoScene {
  /** End of the scene as a fraction of the running time. */
  until: number;
  field: readonly string[];
  accent: string;
}

export const DEMO_TITLE = 'Low Light Ferry';
export const DEMO_DURATION = 96;

/** An invented crossing from night to house lights. No film was sampled. */
const SCENES: readonly DemoScene[] = [
  { until: 0.15, field: ['#0e1a2b', '#1f3a52', '#4e7287'], accent: '#e8b04a' },
  { until: 0.27, field: ['#2a0f0c', '#7a1f14', '#c4471f'], accent: '#f2c879' },
  { until: 0.42, field: ['#1e2a22', '#4d6b4f', '#a9b97a'], accent: '#e9e4c8' },
  { until: 0.56, field: ['#5b2333', '#b0566a', '#e7a9a0'], accent: '#2f6f73' },
  { until: 0.75, field: ['#0f4c5c', '#3c8d93', '#bfd9cf'], accent: '#f4efd9' },
  { until: 0.9, field: ['#d98a3d', '#f0c25e', '#f7e7b4'], accent: '#3b4a6b' },
  { until: 1, field: ['#6e6a86', '#2b2740', '#0b0a12'], accent: '#d8553b' },
];

type Lab = [number, number, number];

/* OKLab conversion, Björn Ottosson, public domain: https://bottosson.github.io/posts/oklab/ */
function toLab(hex: string): Lab {
  const [r, g, b] = (parseHex(hex) as Rgb).map((v) => SRGB_TO_LINEAR[v]) as Lab;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromLab([L, a, b]: Lab): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    linearToSrgbByte(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearToSrgbByte(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearToSrgbByte(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** Deterministic 0–1 noise, so the demo is identical on every load. */
function noise(seed: number): number {
  let h = Math.imul(Math.round(seed) ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

function fieldAt(scene: DemoScene, progress: number): Lab {
  const stops = scene.field.map(toLab);
  const position = Math.min(progress, 0.999999) * (stops.length - 1);
  const i = Math.floor(position);
  const from = stops[i] as Lab;
  const to = stops[i + 1] as Lab;
  return from.map((v, k) => v + ((to[k] as number) - v) * (position - i)) as Lab;
}

/**
 * Draws one synthetic frame: a lit field over a darker floor, crossed by one accent shape.
 * It returns ordinary RGBA pixels, which go through the same analysis as a video frame.
 */
export function drawDemoFrame(time: number, width: number, height: number): Uint8ClampedArray {
  const t = Math.min(1, Math.max(0, time / DEMO_DURATION));
  const index = Math.max(
    0,
    SCENES.findIndex((scene) => t < scene.until),
  );
  const last = t >= 1 ? SCENES.length - 1 : index;
  const scene = SCENES[last] as DemoScene;
  const start = last === 0 ? 0 : (SCENES[last - 1] as DemoScene).until;
  const progress = (t - start) / (scene.until - start);

  const flicker = (noise(time * 1000) - 0.5) * 0.07;
  const [L, a, b] = fieldAt(scene, progress);
  const field = fromLab([L + flicker, a, b]);
  const floor = fromLab([Math.max(0, (L + flicker) * 0.82), a * 0.9, b * 0.9]);
  const accent = parseHex(scene.accent) as Rgb;

  const horizon = height * (0.62 + 0.1 * noise(last + 11));
  const accentWidth = width * (0.08 + 0.12 * noise(last * 31 + Math.floor(progress * 9)));
  const accentX = (width - accentWidth) * (0.12 + 0.76 * progress);
  const accentTop = height * (0.44 - 0.14 * noise(last + 5));
  const accentBottom = height * 0.8;

  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inAccent =
        x >= accentX && x < accentX + accentWidth && y >= accentTop && y < accentBottom;
      const color = inAccent ? accent : y < horizon ? field : floor;
      data.set([color[0], color[1], color[2], 255], (y * width + x) * 4);
    }
  }
  return data;
}
