import type { PosterDoc } from '../doc/document.ts';
import { type Format, pixelSize, toInches } from '../doc/format.ts';
import { PICTURE_SIDE } from '../engine/scan.ts';
import { ExportError, fitsCanvas } from '../export/raster.ts';
import { type ExportTask, runTask } from '../export/run.ts';
import type { ExportReply } from '../export/worker.ts';
import type { Node, Scene } from '../poster/scene.ts';
import { sceneToSvg } from '../poster/svg.ts';
import type { StillRequest } from './reader.ts';

export type FileKind = 'png' | 'pdf' | 'svg' | 'jpeg' | 'webp';
export interface ExportSettings {
  kind: FileKind;
  isTransparent: boolean;
  withBleed: boolean;
  /** Lines that show the printer where to cut. Only a PDF can have them. */
  withMarks: boolean;
  /** For JPEG and WebP, 0 to 1. */
  quality: number;
}
export const DEFAULT_EXPORT: ExportSettings = {
  ...{ kind: 'png', isTransparent: false, withBleed: false, withMarks: false, quality: 0.92 },
};

const EXTENSIONS: Record<FileKind, string> = {
  ...{ png: 'png', pdf: 'pdf', svg: 'svg', jpeg: 'jpg', webp: 'webp' },
};

/** A name that every system accepts, made from the title. */
export function fileName(title: string, extension: string): string {
  const whole = title
    .normalize('NFC')
    // Not allowed in names on Windows, or special in paths.
    .replace(/[<>:"/\\|?*\p{Cc}]+/gu, ' ')
    // Marks that turn the direction of reading could make `gpj.svg` look like another kind of file.
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  // By characters, or an emoji could be cut in half.
  const plain = [...whole].slice(0, 80).join('').trim();
  return `${plain || 'Frameprint poster'}.${extension}`;
}
export const posterName = (doc: PosterDoc, kind: FileKind): string =>
  fileName(doc.fields.title, EXTENSIONS[kind]);

/** The pixels of an exported picture. */
export function exportSize(format: Format, scene: Scene, withBleed: boolean) {
  const { width, height } = pixelSize(format);
  const scale = width / scene.width;
  const extra = withBleed ? Math.round(scene.bleed * scale) * 2 : 0;
  return { width: width + extra, height: height + extra, scale };
}

/** Why a file cannot be made with these settings, or `null` if it can. */
export function exportProblem(
  format: Format,
  scene: Scene,
  { kind, withBleed }: ExportSettings,
): string | null {
  if (kind !== 'jpeg' && kind !== 'webp') return null;
  const { width, height } = exportSize(format, scene, withBleed);
  return fitsCanvas(width, height)
    ? null
    : `${width} × ${height} pixels is too large for this format. Choose PNG or PDF, or lower the resolution.`;
}

function* imagesOf(nodes: readonly Node[]): Generator<Extract<Node, { kind: 'image' }>> {
  for (const node of nodes) {
    if (node.kind === 'image') yield node;
    else if (node.kind === 'clip') yield* imagesOf(node.nodes);
  }
}

/** Whether some letters are left to the fonts of the device, because no bundled font has them. */
export function hasLiveText(scene: Scene): boolean {
  const isLive = (node: Node): boolean =>
    node.kind === 'text' || (node.kind === 'clip' && node.nodes.some(isLive));
  return scene.layers.some(({ nodes }) => nodes.some(isLive));
}

/** A picture up to this much larger than its pixels still looks sharp in print. */
const STRETCH = 1.15;

/** Moments whose small picture is too small for the export, and the size that they need. */
export function stillsFor(scene: Scene, scale: number, longest: number): StillRequest[] {
  const sides = new Map<number, number>();
  for (const { nodes } of scene.layers) {
    for (const { time, crop, w, h } of imagesOf(nodes)) {
      const side = Math.max(w / crop.w, h / crop.h) * scale;
      sides.set(time, Math.max(sides.get(time) ?? 0, side));
    }
  }
  return [...sides]
    .filter(([, side]) => side > PICTURE_SIDE * STRETCH && longest > PICTURE_SIDE * STRETCH)
    .map(([time, side]) => ({ time, side: Math.min(longest, Math.ceil(side)) }))
    .sort((a, b) => a.time - b.time);
}

/** The same scene with other pictures for some of its moments. */
export function withStills(scene: Scene, stills: ReadonlyMap<number, string>): Scene {
  if (stills.size === 0) return scene;
  const swap = (node: Node): Node =>
    node.kind === 'image'
      ? { ...node, href: stills.get(node.time) ?? node.href }
      : node.kind === 'clip'
        ? { ...node, nodes: node.nodes.map(swap) }
        : node;
  return {
    ...scene,
    layers: scene.layers.map((layer) => ({ ...layer, nodes: layer.nodes.map(swap) })),
  };
}

const lengthOf = (value: number, { unit }: Format) => `${Number(value.toFixed(3))}${unit}`;

/** Runs a task in a worker of its own, which is ended when the export is canceled. */
function runInWorker(
  task: ExportTask,
  signal: AbortSignal,
  onProgress: (done: number) => void,
): Promise<Blob> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../export/worker.ts', import.meta.url), { type: 'module' });
    const end = (finish: () => void) => {
      worker.terminate();
      signal.removeEventListener('abort', abort);
      finish();
    };
    const abort = () => end(() => reject(signal.reason));
    signal.addEventListener('abort', abort);
    worker.onmessage = ({ data }: MessageEvent<ExportReply>) => {
      if (data.kind === 'progress') onProgress(data.done);
      else if (data.kind === 'done') end(() => resolve(data.blob));
      else {
        const { message, isForUser } = data;
        end(() => reject(isForUser ? new ExportError(message) : new Error(message)));
      }
    };
    worker.onerror = (event) => {
      event.preventDefault();
      if (event.message) return end(() => reject(new Error(event.message)));
      // Its script could not be loaded, such as after a lost connection. The page has the same
      // code and can do the work itself. It takes turns with it, or nobody could cancel.
      end(() => {
        const here = runTask(task, async (done) => {
          onProgress(done);
          await new Promise((next) => setTimeout(next));
          signal.throwIfAborted();
        });
        resolve(here);
      });
    };
    worker.postMessage(task);
  });
}

/** Writes the poster as a file. */
export async function makePoster(
  scene: Scene,
  doc: PosterDoc,
  settings: ExportSettings,
  signal: AbortSignal,
  onProgress: (done: number) => void = () => undefined,
): Promise<Blob> {
  const { kind, isTransparent, withBleed, withMarks, quality } = settings;
  const { format } = doc;
  const title = doc.fields.title.trim() || 'Frameprint poster';
  if (kind === 'svg') {
    const bleed = withBleed ? (scene.bleed * 2 * format.width) / scene.width : 0;
    const size = {
      width: lengthOf(format.width + bleed, format),
      height: lengthOf(format.height + bleed, format),
    };
    const svg = sceneToSvg(scene, { title, size, isTransparent, withBleed });
    return new Blob([svg], { type: 'image/svg+xml' });
  }
  if (kind === 'pdf') {
    const options = {
      ...{ title, withBleed, withMarks, isTransparent },
      ...{ width: toInches(format.width, format), height: toInches(format.height, format) },
    };
    // Letters of the system are drawn at 300 dots per inch.
    const letterScale = (options.width * 300) / scene.width;
    return runInWorker({ kind: 'pdf', scene, options, letterScale }, signal, onProgress);
  }
  const { width, height } = exportSize(format, scene, withBleed);
  const spec = {
    ...{ type: kind, width, height, quality, dpi: format.dpi },
    ...{ bleed: withBleed ? scene.bleed : 0, isTransparent: isTransparent && kind !== 'jpeg' },
  };
  return runInWorker({ kind: 'raster', scene, spec }, signal, onProgress);
}

export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
