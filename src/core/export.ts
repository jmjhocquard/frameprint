import monoUrl from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2?url&no-inline';
import displayUrl from '../assets/fonts/newsreader-display.woff2?url&no-inline';
import type { FontRole, Measure, Scene } from './compose.ts';
import { FONT_STACKS } from './svg.ts';

const FACES: Record<FontRole, { family: string; url: string }> = {
  display: { family: 'Frameprint Display', url: displayUrl },
  mono: { family: 'Frameprint Mono', url: monoUrl },
};

const fontOf = (font: FontRole, size: number) => `${size}px ${FONT_STACKS[font]}`;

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
    Object.values(FACES).map(async ({ family, url }) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Font request failed with ${response.status}.`);
      const buffer = await response.arrayBuffer();
      document.fonts.add(await new FontFace(family, buffer).load());
      return `@font-face{font-family:'${family}';src:url(data:font/woff2;base64,${toBase64(buffer)}) format('woff2')}`;
    }),
  )
    .then((rules) => rules.join(''))
    .catch(() => '');
  return fontCss;
}

/** Text is measured at a fixed size and scaled, so results never depend on hinting. */
export function createMeasure(): Measure {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) throw new Error('Canvas 2D is not available in this browser.');
  context.textRendering = 'geometricPrecision';
  return (text, font, size) => {
    context.font = fontOf(font, 100);
    return (context.measureText(text).width * size) / 100;
  };
}

export async function sceneToPng(scene: Scene): Promise<Blob> {
  await loadPosterFonts();
  const canvas = document.createElement('canvas');
  canvas.width = scene.width;
  canvas.height = scene.height;
  try {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D is not available in this browser.');
    context.fillStyle = scene.background;
    context.fillRect(0, 0, scene.width, scene.height);
    for (const cell of scene.cells) {
      context.fillStyle = cell.fill;
      context.fillRect(cell.x, cell.y, cell.w, cell.h);
    }
    context.textRendering = 'geometricPrecision';
    for (const run of scene.texts) {
      context.font = fontOf(run.font, run.size);
      context.fillStyle = run.fill;
      context.fillText(run.text, run.x, run.y);
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('The browser returned no image.');
    return blob;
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
