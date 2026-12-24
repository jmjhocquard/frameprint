import creditsUrl from '../assets/fonts/archivo-credits.woff2?url&no-inline';
import titleUrl from '../assets/fonts/archivo-title.woff2?url&no-inline';
import type { Encode } from './film.ts';
import type { FontRole, Measure, Scene, Shape } from './scene.ts';
import { FONT_STACKS, FONT_WEIGHTS, stopAt } from './svg.ts';

const FACES: Record<FontRole, { family: string; url: string }> = {
  title: { family: 'Frameprint Title', url: titleUrl },
  credits: { family: 'Frameprint Credits', url: creditsUrl },
};

function toBase64(buffer: ArrayBuffer): string {
  let binary = '';
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

let fontCss: Promise<string> | undefined;

/**
 * Loads the two poster faces and returns them as self-contained @font-face rules.
 * Preview, PNG and SVG share this one result: if the files cannot be fetched, all three
 * fall back to the same system fonts and the rules are empty.
 */
export function loadPosterFonts(): Promise<string> {
  fontCss ??= Promise.all(
    (Object.keys(FACES) as FontRole[]).map(async (role) => {
      const { family, url } = FACES[role];
      const weight = FONT_WEIGHTS[role];
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Font request failed with ${response.status}.`);
      const buffer = await response.arrayBuffer();
      document.fonts.add(await new FontFace(family, buffer, { weight: `${weight}` }).load());
      return `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/woff2;base64,${toBase64(buffer)}) format('woff2')}`;
    }),
  )
    .then((rules) => rules.join(''))
    .catch(() => '');
  return fontCss;
}

/**
 * Text is measured and drawn at this one size, then scaled. Firefox snaps the type size of a
 * canvas but not of an SVG, so the same title would come out wider in one file than the other.
 */
const TYPE_SIZE = 100;
const fontOf = (font: FontRole) => `${FONT_WEIGHTS[font]} ${TYPE_SIZE}px ${FONT_STACKS[font]}`;

export function createMeasure(): Measure {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) throw new Error('Canvas 2D is not available in this browser.');
  context.textRendering = 'geometricPrecision';
  const metrics = (text: string, font: FontRole) => {
    context.font = fontOf(font);
    return context.measureText(text);
  };
  return Object.assign(
    (text: string, font: FontRole, size: number) => (metrics(text, font).width * size) / TYPE_SIZE,
    {
      bearing: (text: string, font: FontRole, size: number) =>
        (-metrics(text, font).actualBoundingBoxLeft * size) / TYPE_SIZE,
    },
  );
}

/** Draws RGBA pixels into a JPEG data URL. One canvas serves every call. */
export function createEncoder(): Encode {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is not available in this browser.');
  return (data, width, height) => {
    canvas.width = width;
    canvas.height = height;
    const image = new ImageData(width, height);
    image.data.set(data);
    context.putImageData(image, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.9);
  };
}

async function loadPicture(href: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = href;
  await image.decode();
  return image;
}

async function drawShape(context: CanvasRenderingContext2D, shape: Shape): Promise<void> {
  if (shape.kind === 'path') {
    context.fillStyle = shape.fill;
    context.fill(new Path2D(shape.d));
    return;
  }
  const { x, y, w, h } = shape;
  if (shape.kind === 'image') {
    const picture = await loadPicture(shape.href);
    // Fills the box and crops what is left over, like "slice" in SVG.
    const scale = Math.max(w / picture.naturalWidth, h / picture.naturalHeight);
    const [cropW, cropH] = [w / scale, h / scale];
    const left = (picture.naturalWidth - cropW) / 2;
    const top = (picture.naturalHeight - cropH) / 2;
    context.drawImage(picture, left, top, cropW, cropH, x, y, w, h);
    return;
  }
  if (typeof shape.fill === 'string') context.fillStyle = shape.fill;
  else {
    const gradient = context.createLinearGradient(0, y, 0, y + h);
    shape.fill.forEach((color, i, all) => {
      gradient.addColorStop(stopAt(i, all.length), color);
    });
    context.fillStyle = gradient;
  }
  context.fillRect(x, y, w, h);
}

/** Signature and header of a PNG, which every other part has to follow. */
const PNG_HEAD = 33;
/** A `pHYs` chunk of 11811 pixels per meter, with its checksum. */
const PRINT_DENSITY = new Uint8Array([
  ...[0, 0, 0, 9, 0x70, 0x48, 0x59, 0x73, 0, 0, 0x2e, 0x23, 0, 0, 0x2e, 0x23, 1],
  ...[0x78, 0xa5, 0x3f, 0x76],
]);
/** Marks a PNG as 300 dpi. Layout programs would otherwise place it at 72 dpi, two meters wide. */
const forPrint = (png: Blob) =>
  new Blob([png.slice(0, PNG_HEAD), PRINT_DENSITY, png.slice(PNG_HEAD)], { type: png.type });

/** Paints a scene at `scale` times its own size. */
export async function sceneToPng(scene: Scene, scale = 1): Promise<Blob> {
  await loadPosterFonts();
  const canvas = document.createElement('canvas');
  canvas.width = scene.width * scale;
  canvas.height = scene.height * scale;
  try {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D is not available in this browser.');
    context.scale(scale, scale);
    context.imageSmoothingQuality = 'high';
    context.fillStyle = scene.background;
    context.fillRect(0, 0, scene.width, scene.height);
    for (const shape of scene.shapes) await drawShape(context, shape);
    context.textRendering = 'geometricPrecision';
    for (const run of scene.texts) {
      const zoom = run.size / TYPE_SIZE;
      context.save();
      context.translate(run.x, run.y);
      context.scale(zoom, zoom);
      context.font = fontOf(run.font);
      context.fillStyle = run.fill;
      context.fillText(run.text, 0, 0);
      context.restore();
    }
    // A canvas over the browser's size limit stays empty instead of failing.
    if (context.getImageData(0, 0, 1, 1).data[3] === 0) throw new Error('The canvas is too large.');
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('The browser returned no image.');
    return forPrint(blob);
  } finally {
    // Safari keeps large canvas backing stores alive until they are resized.
    canvas.width = 0;
  }
}

export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
