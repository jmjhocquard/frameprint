import type { Scene } from '../poster/scene.ts';
import { type PdfOptions, sceneToPdf } from './pdf.ts';
import { drawLetters, type OnProgress, type RasterSpec, sceneToRaster } from './raster.ts';

export type ExportTask =
  | { kind: 'raster'; scene: Scene; spec: RasterSpec }
  | { kind: 'pdf'; scene: Scene; options: Omit<PdfOptions, 'drawText'>; letterScale: number };

/** Makes the file of a task, in a worker or, where none can be started, in the page. */
export const runTask = (task: ExportTask, onProgress?: OnProgress): Promise<Blob> =>
  task.kind === 'raster'
    ? sceneToRaster(task.scene, task.spec, onProgress)
    : sceneToPdf(
        task.scene,
        { ...task.options, drawText: (node) => drawLetters(node, task.letterScale) },
        onProgress,
      );
