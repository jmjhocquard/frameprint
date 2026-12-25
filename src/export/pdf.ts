import { type Box, center, type Node, type Paint, type Scene } from '../poster/scene.ts';
import { boxPath } from '../poster/shapes.ts';
import { bytesOf, deflate, jpegInfo } from './bytes.ts';

const POINTS_PER_MM = 72 / 25.4;
/** Length of a crop mark and its distance from the trimmed edge, in points. */
const MARK = { length: 5 * POINTS_PER_MM, gap: 3 * POINTS_PER_MM, width: 0.25 };

/** A line of system text as a picture of its coverage, 0 to 255, for its box on the sheet. */
export interface Coverage {
  box: Box;
  width: number;
  height: number;
  alpha: Uint8Array;
  /** Three bytes a pixel for letters with colors of their own, such as emoji. */
  rgb: Uint8Array | null;
}
export type DrawText = (node: Extract<Node, { kind: 'text' }>) => Promise<Coverage>;

export interface PdfOptions {
  title: string;
  /** The trimmed sheet in inches. */
  width: number;
  height: number;
  withBleed: boolean;
  withMarks: boolean;
  isTransparent: boolean;
  drawText: DrawText;
}

const n = (value: number): string => {
  const text = value.toFixed(4).replace(/\.?0+$/, '');
  return text === '-0' ? '0' : text;
};
const channels = (hex: string) =>
  [1, 3, 5].map((at) => n(Number.parseInt(hex.slice(at, at + 2), 16) / 255)).join(' ');

/** Path data of the scene as PDF operators. Quadratic curves become cubic ones. */
export function pdfPath(d: string): string {
  const out: string[] = [];
  let [x, y] = [0, 0];
  for (const [, command, rest] of d.matchAll(/([MLCQZ])([^MLCQZ]*)/g)) {
    const v = (rest?.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number);
    if (command === 'Z') {
      out.push('h');
      continue;
    }
    const size = command === 'C' ? 6 : command === 'Q' ? 4 : 2;
    for (let i = 0; i + size <= v.length; i += size) {
      const p = v.slice(i, i + size) as number[];
      const [toX, toY] = [p[size - 2] as number, p[size - 1] as number];
      if (command === 'Q') {
        const [cx, cy] = p as [number, number];
        const near = (from: number, c: number) => from + (2 / 3) * (c - from);
        const curve = [near(x, cx), near(y, cy), near(toX, cx), near(toY, cy), toX, toY];
        out.push(`${curve.map(n).join(' ')} c`);
      } else {
        const operator = command === 'C' ? 'c' : command === 'M' && i === 0 ? 'm' : 'l';
        out.push(`${p.map(n).join(' ')} ${operator}`);
      }
      [x, y] = [toX, toY];
    }
  }
  return out.join('\n');
}

/** The objects of a file, in the order in which they get their numbers. */
class Objects {
  private readonly bodies: (Uint8Array[] | null)[] = [];
  private readonly encoder = new TextEncoder();

  reserve(): number {
    this.bodies.push(null);
    return this.bodies.length;
  }
  set(id: number, dictionary: string, stream?: Uint8Array) {
    const text = (value: string) => this.encoder.encode(value);
    this.bodies[id - 1] = stream
      ? [text(`${dictionary}\nstream\n`), stream, text('\nendstream')]
      : [text(dictionary)];
  }
  add(dictionary: string, stream?: Uint8Array): number {
    const id = this.reserve();
    this.set(id, dictionary, stream);
    return id;
  }
  async addPacked(entries: string, stream: Uint8Array): Promise<number> {
    const packed = await deflate(stream);
    return this.add(`<<${entries}/Filter/FlateDecode/Length ${packed.length}>>`, packed);
  }

  write(root: number, info: number): Blob {
    const parts: Uint8Array[] = [];
    let length = 0;
    const push = (part: Uint8Array | string) => {
      const bytes = typeof part === 'string' ? this.encoder.encode(part) : part;
      parts.push(bytes);
      length += bytes.length;
    };
    push('%PDF-1.7\n');
    // Four bytes above 127 tell programs that this is not a text file.
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    const offsets = this.bodies.map((body, i) => {
      const at = length;
      push(`${i + 1} 0 obj\n`);
      for (const part of body ?? []) push(part);
      push('\nendobj\n');
      return at;
    });
    const table = length;
    push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
    push(offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join(''));
    push(`trailer\n<</Size ${offsets.length + 1}/Root ${root} 0 R/Info ${info} 0 R>>\n`);
    push(`startxref\n${table}\n%%EOF\n`);
    return new Blob(parts as BlobPart[], { type: 'application/pdf' });
  }
}

/** Text of the document information, in UTF-16 so that every script works. */
const hexText = (text: string) => {
  const units = Array.from({ length: text.length }, (_, i) =>
    text.charCodeAt(i).toString(16).padStart(4, '0'),
  );
  return `<feff${units.join('')}>`;
};

/** Collects the operators of a page or a group, and what they refer to. */
class Content {
  readonly operators: string[] = [];
  private readonly resources = {
    ExtGState: new Map<string, string>(),
    XObject: new Map<string, string>(),
    Shading: new Map<string, string>(),
  };
  push(...lines: string[]) {
    this.operators.push(...lines);
  }
  use(kind: 'ExtGState' | 'XObject' | 'Shading', value: string): string {
    const known = this.resources[kind];
    const name = known.get(value) ?? `${kind[0]}${known.size}`;
    known.set(value, name);
    return name;
  }
  dictionary(): string {
    const kinds = Object.entries(this.resources).filter(([, known]) => known.size > 0);
    const lists = kinds.map(
      ([kind, known]) =>
        `/${kind}<<${[...known].map(([value, name]) => `/${name} ${value}`).join('')}>>`,
    );
    return `/Resources<<${lists.join('')}>>`;
  }
  bytes(): Uint8Array {
    return new TextEncoder().encode(this.operators.join('\n'));
  }
}

const faintState = (opacity: number) => `<</ca ${n(opacity)}/CA ${n(opacity)}>>`;

function shading({ from, to, stops }: Exclude<Paint, string>): string {
  type Stop = (typeof stops)[number];
  const pairs = stops.slice(1).map((stop, i) => [stops[i] as Stop, stop] as const);
  // Two stops at one place are a hard edge. Without a length between them there is no function, and
  // bounds have to rise.
  const long = pairs.filter(([before, stop]) => n(before.at) !== n(stop.at));
  const kept = long.length > 0 ? long : pairs;
  const pieces = kept.map(([before, stop]) => {
    return `<</FunctionType 2/Domain[0 1]/C0[${channels(before.color)}]/C1[${channels(stop.color)}]/N 1>>`;
  });
  const inner = kept.slice(0, -1).map(([, { at }]) => n(at));
  const [start, end] = [stops[0]?.at ?? 0, stops.at(-1)?.at ?? 1];
  const all = `<</FunctionType 3/Domain[${n(start)} ${n(end)}]/Functions[${pieces.join('')}]/Bounds[${inner.join(' ')}]/Encode[${pieces.map(() => '0 1').join(' ')}]>>`;
  const along = (at: number, axis: 0 | 1) => from[axis] + (to[axis] - from[axis]) * at;
  const line = [along(start, 0), along(start, 1), along(end, 0), along(end, 1)].map(n).join(' ');
  return `<</ShadingType 2/ColorSpace/DeviceRGB/Coords[${line}]/Domain[${n(start)} ${n(end)}]/Function ${all}/Extend[true true]>>`;
}

/**
 * Writes a scene as a PDF with one page. Shapes and letters stay shapes, photographs keep the JPEG
 * data they came with, and colors are plain RGB: this is not a certified format for prepress.
 */
export async function sceneToPdf(
  scene: Scene,
  options: PdfOptions,
  onProgress: (done: number) => void | Promise<void> = () => undefined,
): Promise<Blob> {
  const { withMarks, isTransparent, drawText } = options;
  const objects = new Objects();
  const [width, height] = [options.width * 72, options.height * 72];
  const scale = width / scene.width;
  const bleed = options.withBleed ? scene.bleed : 0;
  /** Where the crop marks end: outside of the bleed, and never too close to the sheet. */
  const near = Math.max(bleed * scale, MARK.gap);
  const edge = withMarks ? near + MARK.length : bleed * scale;
  const [pageWidth, pageHeight] = [width + edge * 2, height + edge * 2];
  const sheet: Box = {
    ...{ x: -bleed, y: -bleed },
    ...{ w: scene.width + bleed * 2, h: scene.height + bleed * 2 },
  };

  const images = new Map<string, number>();
  const imageOf = (href: string): number => {
    const known = images.get(href);
    if (known) return known;
    const data = bytesOf(href);
    const info = jpegInfo(data);
    const space = info.channels === 1 ? 'DeviceGray' : 'DeviceRGB';
    const id = objects.add(
      `<</Type/XObject/Subtype/Image/Width ${info.width}/Height ${info.height}/ColorSpace/${space}/BitsPerComponent 8/Interpolate true/Filter/DCTDecode/Length ${data.length}>>`,
      data,
    );
    images.set(href, id);
    return id;
  };

  const place = (content: Content, id: number, { x, y, w, h }: Box) =>
    content.push(
      // A picture fills the unit square from its lower edge up, and here y runs down.
      `q ${n(w)} 0 0 ${n(-h)} ${n(x)} ${n(y + h)} cm /${content.use('XObject', `${id} 0 R`)} Do Q`,
    );

  const draw = async (content: Content, node: Node): Promise<void> => {
    const opacity = 'opacity' in node ? (node.opacity ?? 1) : 1;
    content.push('q');
    if (opacity < 1) content.push(`/${content.use('ExtGState', faintState(opacity))} gs`);
    switch (node.kind) {
      case 'rect':
      case 'path': {
        const d = node.kind === 'path' ? node.d : boxPath(node);
        if (typeof node.fill === 'string') {
          content.push(`${channels(node.fill)} rg`, pdfPath(d), 'f');
        } else {
          const name = content.use('Shading', shading(node.fill));
          content.push(pdfPath(d), 'W n', `/${name} sh`);
        }
        break;
      }
      case 'line': {
        const cap = node.round ? 1 : 0;
        content.push(`${channels(node.color)} RG ${n(node.width)} w ${cap} J ${cap} j`);
        content.push(pdfPath(node.d), 'S');
        break;
      }
      case 'image': {
        const { crop, x, y, w, h } = node;
        const isWhole = crop.x <= 0 && crop.y <= 0 && crop.w >= 1 && crop.h >= 1;
        if (!isWhole) content.push(pdfPath(boxPath(node)), 'W n');
        const [fullW, fullH] = [w / crop.w, h / crop.h];
        const full = { x: x - crop.x * fullW, y: y - crop.y * fullH, w: fullW, h: fullH };
        place(content, imageOf(node.href), full);
        break;
      }
      case 'text': {
        const { box, width: w, height: h, alpha, rgb } = await drawText(node);
        const mask = await objects.addPacked(
          `/Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceGray/BitsPerComponent 8`,
          alpha,
        );
        if (rgb) {
          const id = await objects.addPacked(
            `/Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/SMask ${mask} 0 R`,
            rgb,
          );
          place(content, id, box);
          break;
        }
        // One pixel of the color, seen through the shape of the letters.
        const color = [1, 3, 5].map((at) => node.color.slice(at, at + 2)).join('');
        const id = objects.add(
          `<</Type/XObject/Subtype/Image/Width 1/Height 1/ColorSpace/DeviceRGB/BitsPerComponent 8/SMask ${mask} 0 R/Filter/ASCIIHexDecode/Length 7>>`,
          new TextEncoder().encode(`${color}>`),
        );
        place(content, id, box);
        break;
      }
      case 'clip':
        content.push(pdfPath(node.d), 'W n');
        for (const inner of node.nodes) await draw(content, inner);
        break;
    }
    content.push('Q');
  };

  const page = new Content();
  page.push('q', `${n(scale)} 0 0 ${n(-scale)} ${n(edge)} ${n(pageHeight - edge)} cm`);
  // Nothing may be printed beyond the bleed, where the crop marks are.
  page.push(pdfPath(boxPath(sheet)), 'W n');
  if (!isTransparent) page.push(`${channels(scene.paper)} rg`, pdfPath(boxPath(sheet)), 'f');
  for (const [index, layer] of scene.layers.entries()) {
    await onProgress(index / scene.layers.length);
    page.push('q');
    if (layer.rotation) {
      const [cx, cy] = center(layer.box);
      const angle = (layer.rotation * Math.PI) / 180;
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const [e, g] = [cx - cx * cos + cy * sin, cy - cx * sin - cy * cos];
      page.push(`${[cos, sin, -sin, cos, e, g].map(n).join(' ')} cm`);
    }
    if (layer.opacity < 1) {
      // Drawn as one, so that overlapping shapes do not shine through each other.
      const group = new Content();
      for (const node of layer.nodes) await draw(group, node);
      const reach = Math.hypot(sheet.w, sheet.h);
      const bounds = [-reach, -reach, reach * 2, reach * 2].map(n).join(' ');
      const id = await objects.addPacked(
        `/Type/XObject/Subtype/Form/BBox[${bounds}]/Group<</S/Transparency/CS/DeviceRGB>>${group.dictionary()}`,
        group.bytes(),
      );
      page.push(`/${page.use('ExtGState', faintState(layer.opacity))} gs`);
      page.push(`/${page.use('XObject', `${id} 0 R`)} Do`);
    } else for (const node of layer.nodes) await draw(page, node);
    page.push('Q');
  }
  page.push('Q');
  if (withMarks) {
    page.push(`0 G ${MARK.width} w`);
    for (const x of [edge, edge + width]) {
      page.push(`${n(x)} 0 m ${n(x)} ${n(edge - near)} l S`);
      page.push(`${n(x)} ${n(pageHeight)} m ${n(x)} ${n(pageHeight - edge + near)} l S`);
    }
    for (const y of [edge, edge + height]) {
      page.push(`0 ${n(y)} m ${n(edge - near)} ${n(y)} l S`);
      page.push(`${n(pageWidth)} ${n(y)} m ${n(pageWidth - edge + near)} ${n(y)} l S`);
    }
  }

  const [catalog, pages] = [objects.reserve(), objects.reserve()];
  const contents = await objects.addPacked('', page.bytes());
  const box = (by: number) =>
    `[${[edge - by, edge - by, edge + width + by, edge + height + by].map(n).join(' ')}]`;
  const leaf = objects.add(
    `<</Type/Page/Parent ${pages} 0 R/MediaBox[0 0 ${n(pageWidth)} ${n(pageHeight)}]/TrimBox${box(0)}/BleedBox${box(bleed * scale)}/Group<</S/Transparency/CS/DeviceRGB>>${page.dictionary()}/Contents ${contents} 0 R>>`,
  );
  objects.set(pages, `<</Type/Pages/Kids[${leaf} 0 R]/Count 1>>`);
  objects.set(
    catalog,
    `<</Type/Catalog/Pages ${pages} 0 R/ViewerPreferences<</DisplayDocTitle true>>>>`,
  );
  const info = objects.add(
    `<</Title${hexText(options.title || 'Frameprint poster')}/Producer(Frameprint)>>`,
  );
  return objects.write(catalog, info);
}
