import type { Fill, FontRole, Scene, Shape } from './scene.ts';
import { cleanTitle } from './type.ts';

export const FONT_STACKS: Record<FontRole, string> = {
  title: "'Frameprint Title', 'Arial Black', Arial, sans-serif",
  credits: "'Frameprint Credits', 'Arial Narrow', Arial, sans-serif",
};

/** The title face is heavy, so letters it lacks come from the bold of another font. */
export const FONT_WEIGHTS: Record<FontRole, number> = { title: 700, credits: 400 };

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const round = (value: number) => Number(value.toFixed(2));

/** The position of gradient color `i` of `count`: the middle of its slice, 0 to 1. */
export const stopAt = (i: number, count: number) => (i + 0.5) / count;

export interface Markup {
  /** Paper, gradients and artwork. */
  art: string;
  title: string;
  credits: string;
}

/**
 * The drawing instructions of a scene. The preview and the SVG export share this markup, so
 * they cannot differ. `prefix` keeps gradient ids apart when several scenes share a page.
 */
export function sceneMarkup(scene: Scene, prefix = ''): Markup {
  const { width, height, background, shapes, texts } = scene;
  const gradients: string[] = [];
  const paint = (fill: Fill) => {
    if (typeof fill === 'string') return fill;
    const id = `${prefix}g${gradients.length}`;
    const stops = fill.map(
      (color, i) =>
        `<stop offset="${Number(stopAt(i, fill.length).toFixed(4))}" stop-color="${color}"/>`,
    );
    gradients.push(`<linearGradient id="${id}" x2="0" y2="1">${stops.join('')}</linearGradient>`);
    return `url(#${id})`;
  };
  const draw = (shape: Shape) => {
    if (shape.kind === 'path') return `<path d="${shape.d}" fill="${shape.fill}"/>`;
    const box = `x="${shape.x}" y="${shape.y}" width="${shape.w}" height="${shape.h}"`;
    return shape.kind === 'rect'
      ? `<rect ${box} fill="${paint(shape.fill)}" shape-rendering="crispEdges"/>`
      : `<image ${box} href="${escapeXml(shape.href)}" preserveAspectRatio="xMidYMid slice"/>`;
  };
  const write = (font: FontRole) =>
    texts
      .filter((run) => run.font === font)
      .map((t) => {
        const length =
          t.width > 0 ? ` textLength="${round(t.width)}" lengthAdjust="spacingAndGlyphs"` : '';
        return `<text x="${round(t.x)}" y="${round(t.y)}"${length} font-family="${escapeXml(FONT_STACKS[t.font])}" font-weight="${FONT_WEIGHTS[t.font]}" font-size="${round(t.size)}" fill="${t.fill}" text-rendering="geometricPrecision">${escapeXml(t.text)}</text>`;
      })
      .join('\n');
  const drawn = shapes.map(draw);
  const art = [
    gradients.length > 0 && `<defs>${gradients.join('')}</defs>`,
    `<rect class="paper" width="${width}" height="${height}" fill="${background}"/>`,
    ...drawn,
  ];
  return { art: art.filter(Boolean).join('\n'), title: write('title'), credits: write('credits') };
}

/** Serializes a scene. `fontCss` holds the @font-face rules that make the file self-contained. */
export function sceneToSvg(scene: Scene, title: string, fontCss = ''): string {
  const { width, height } = scene;
  const markup = sceneMarkup(scene);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<title>${escapeXml(cleanTitle(title) || 'Frameprint poster')}</title>`,
    fontCss && `<style>${fontCss}</style>`,
    markup.art,
    markup.title,
    markup.credits,
    '</svg>',
  ]
    .filter(Boolean)
    .join('\n');
}

/** A safe download name: `low-light-ferry-4x3.svg`, or `low-light-ferry-4x3-6000px.png`. */
export function exportName(title: string, ratio: string, pixels?: number): string {
  const slug = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const stem = `${slug || 'frameprint'}-${ratio.replace(':', 'x')}`;
  return pixels === undefined ? `${stem}.svg` : `${stem}-${pixels}px.png`;
}
