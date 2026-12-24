import { cleanTitle, type FontRole, type Scene } from './compose.ts';

export const FONT_STACKS: Record<FontRole, string> = {
  display: "'Frameprint Display', Georgia, serif",
  mono: "'Frameprint Mono', 'Courier New', monospace",
};

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const round = (value: number) => Number(value.toFixed(2));

/** Serializes a scene. `fontCss` holds the @font-face rules that make the file self-contained. */
export function sceneToSvg(scene: Scene, title: string, fontCss = ''): string {
  const { width, height, background, cells, texts } = scene;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<title>${escapeXml(cleanTitle(title) || 'Frameprint poster')}</title>`,
    fontCss && `<style>${fontCss}</style>`,
    `<rect width="${width}" height="${height}" fill="${background}"/>`,
    '<g shape-rendering="crispEdges">',
    ...cells.map(
      (c) => `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" fill="${c.fill}"/>`,
    ),
    '</g>',
    ...texts.map(
      (t) =>
        `<text x="${round(t.x)}" y="${round(t.y)}" font-family="${escapeXml(FONT_STACKS[t.font])}" font-size="${round(t.size)}" fill="${t.fill}" text-rendering="geometricPrecision">${escapeXml(t.text)}</text>`,
    ),
    '</svg>',
  ]
    .filter(Boolean)
    .join('\n');
}

/** A safe download name such as `low-light-ferry-4x3.png`. */
export function exportName(title: string, ratio: string, extension: 'svg' | 'png'): string {
  const slug = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'frameprint'}-${ratio.replace(':', 'x')}.${extension}`;
}
