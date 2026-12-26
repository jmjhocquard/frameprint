import { type Box, center, type Layer, type Node, type Paint, type Scene } from './scene.ts';
import { boxPath, f } from './shapes.ts';

export const escapeXml = (value: string): string =>
  value
    // XML allows no control characters but these, not even escaped. Some programs paste others.
    .replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, ' ')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

export const LIVE_FONTS = "system-ui, 'Noto Sans', Arial, sans-serif";

const sized = ({ x, y, w, h }: Box) => `x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"`;

/**
 * The markup of a scene. The preview puts it into the page and the export into a file, so the two
 * cannot differ. `prefix` keeps the ids of several scenes on one page apart.
 */
export class SvgWriter {
  private readonly defs: string[] = [];
  private readonly known = new Map<string, string>();
  private readonly prefix: string;
  private readonly source: (time: number, href: string) => string;

  /** `source` can put a larger picture in the place of the small one of a moment. */
  constructor(prefix = '', source = (_: number, href: string) => href) {
    this.prefix = prefix;
    this.source = source;
  }

  /** Writes a definition once, however often it is used. */
  private define(content: string, make: (id: string) => string): string {
    const known = this.known.get(content);
    if (known) return known;
    const id = `${this.prefix}d${this.known.size}`;
    this.known.set(content, id);
    this.defs.push(make(id));
    return id;
  }

  private paint(fill: Paint): string {
    if (typeof fill === 'string') return fill;
    const { from, to, stops } = fill;
    const body = stops
      .map(({ at, color }) => `<stop offset="${f(at * 100) / 100}" stop-color="${color}"/>`)
      .join('');
    const line = `x1="${f(from[0])}" y1="${f(from[1])}" x2="${f(to[0])}" y2="${f(to[1])}"`;
    const id = this.define(
      `${line}${body}`,
      (name) =>
        `<linearGradient id="${name}" gradientUnits="userSpaceOnUse" ${line}>${body}</linearGradient>`,
    );
    return `url(#${id})`;
  }

  private image(node: Extract<Node, { kind: 'image' }>, faint: string): string {
    const { crop, x, y, w, h } = node;
    const href = escapeXml(this.source(node.time, node.href));
    const isWhole = crop.x <= 0 && crop.y <= 0 && crop.w >= 1 && crop.h >= 1;
    // The picture is one unit wide and high wherever it is defined, and stretched where it is used.
    const picture = this.define(
      href,
      (id) => `<image id="${id}" width="1" height="1" preserveAspectRatio="none" href="${href}"/>`,
    );
    const [sx, sy] = [w / crop.w, h / crop.h];
    const move = `matrix(${n(sx)} 0 0 ${n(sy)} ${n(x - crop.x * sx)} ${n(y - crop.y * sy)})`;
    const use = `<use href="#${picture}" transform="${move}"${isWhole ? faint : ''}/>`;
    if (isWhole) return use;
    const clip = this.clip(boxPath(node));
    return `<g clip-path="url(#${clip})"${faint}>${use}</g>`;
  }

  private clip(d: string): string {
    return this.define(`clip${d}`, (id) => `<clipPath id="${id}"><path d="${d}"/></clipPath>`);
  }

  node(node: Node): string {
    const faint =
      'opacity' in node && node.opacity !== undefined && node.opacity < 1
        ? // Finer than other numbers: pictures that melt into each other add up many faint ones.
          ` opacity="${n(node.opacity)}"`
        : '';
    switch (node.kind) {
      case 'rect':
        return `<rect ${sized(node)} fill="${this.paint(node.fill)}"${faint}/>`;
      case 'path':
        return `<path d="${node.d}" fill="${this.paint(node.fill)}"${faint}/>`;
      case 'line':
        return `<path d="${node.d}" fill="none" stroke="${node.color}" stroke-width="${f(node.width)}"${node.round ? ' stroke-linecap="round" stroke-linejoin="round"' : ''}${faint}/>`;
      case 'image':
        return this.image(node, faint);
      case 'text':
        return `<text${this.turn(node)} x="${f(node.x)}" y="${f(node.y)}" textLength="${f(node.width)}" lengthAdjust="spacingAndGlyphs" font-family="${escapeXml(LIVE_FONTS)}" font-size="${f(node.size)}" fill="${node.color}">${escapeXml(node.text)}</text>`;
      case 'clip':
        return `<g clip-path="url(#${this.clip(node.d)})">${node.nodes.map((n) => this.node(n)).join('')}</g>`;
    }
  }

  private turn({ turn, x, y }: { turn?: 'up' | 'down'; x: number; y: number }): string {
    return turn ? ` transform="rotate(${turn === 'up' ? -90 : 90} ${f(x)} ${f(y)})"` : '';
  }

  layer(layer: Layer): string {
    const [cx, cy] = center(layer.box);
    const turn = layer.rotation
      ? ` transform="rotate(${f(layer.rotation)} ${f(cx)} ${f(cy)})"`
      : '';
    const faint = layer.opacity < 1 ? ` opacity="${f(layer.opacity)}"` : '';
    const nodes = layer.nodes.map((node) => this.node(node)).join('\n');
    return `<g${turn}${faint}>${nodes}</g>`;
  }

  /** What the layers written so far refer to. Has to be read after them. */
  definitions(): string {
    return this.defs.length ? `<defs>${this.defs.join('')}</defs>` : '';
  }
}

const n = (value: number) => Number(value.toFixed(4));

export interface SvgOptions {
  title: string;
  /** The size of the sheet as it is printed, such as `210mm`. */
  size?: { width: string; height: string };
  /** Leaves the paper out, so that only what is drawn on it shows. */
  isTransparent?: boolean;
  withBleed?: boolean;
  source?: (time: number, href: string) => string;
}

export function sceneToSvg(scene: Scene, options: SvgOptions): string {
  const { title, size, isTransparent = false, withBleed = false, source } = options;
  const bleed = withBleed ? scene.bleed : 0;
  const [w, h] = [scene.width + bleed * 2, scene.height + bleed * 2];
  const writer = new SvgWriter('', source);
  const layers = scene.layers.map((layer) => writer.layer(layer));
  const paper = `<rect x="${f(-bleed)}" y="${f(-bleed)}" width="${f(w)}" height="${f(h)}" fill="${scene.paper}"/>`;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size?.width ?? f(w)}" height="${size?.height ?? f(h)}" viewBox="${f(-bleed)} ${f(-bleed)} ${f(w)} ${f(h)}">`,
    `<title>${escapeXml(title || 'Frameprint poster')}</title>`,
    writer.definitions(),
    isTransparent ? '' : paper,
    ...layers,
    '</svg>',
  ]
    .filter(Boolean)
    .join('\n');
}
