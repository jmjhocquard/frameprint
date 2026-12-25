/// <reference lib="webworker" />
import type { Scene } from '../poster/scene.ts';
import { type PdfOptions, sceneToPdf } from './pdf.ts';
import { drawLetters, ExportError, type RasterSpec, sceneToRaster } from './raster.ts';

declare const self: DedicatedWorkerGlobalScope;

export type ExportTask =
  | { kind: 'raster'; scene: Scene; spec: RasterSpec }
  | { kind: 'pdf'; scene: Scene; options: Omit<PdfOptions, 'drawText'>; letterScale: number };
export type ExportReply =
  | { kind: 'progress'; done: number }
  | { kind: 'done'; blob: Blob }
  /** `isForUser` if the message says what can be done. */
  | { kind: 'failed'; message: string; isForUser: boolean };

const post = (reply: ExportReply) => self.postMessage(reply);

self.onmessage = async ({ data: task }: MessageEvent<ExportTask>) => {
  try {
    const blob =
      task.kind === 'raster'
        ? await sceneToRaster(task.scene, task.spec, (done) => post({ kind: 'progress', done }))
        : await sceneToPdf(task.scene, {
            ...task.options,
            drawText: (node) => drawLetters(node, task.letterScale),
          });
    post({ kind: 'done', blob });
  } catch (error) {
    const message = String((error as Error)?.message ?? error);
    post({ kind: 'failed', message, isForUser: error instanceof ExportError });
  }
};
