/// <reference lib="webworker" />
import { ExportError } from './raster.ts';
import { type ExportTask, runTask } from './run.ts';

declare const self: DedicatedWorkerGlobalScope;

export type ExportReply =
  | { kind: 'progress'; done: number }
  | { kind: 'done'; blob: Blob }
  /** `isForUser` if the message says what can be done. */
  | { kind: 'failed'; message: string; isForUser: boolean };

const post = (reply: ExportReply) => self.postMessage(reply);

self.onmessage = async ({ data: task }: MessageEvent<ExportTask>) => {
  try {
    post({ kind: 'done', blob: await runTask(task, (done) => post({ kind: 'progress', done })) });
  } catch (error) {
    const message = String((error as Error)?.message ?? error);
    post({ kind: 'failed', message, isForUser: error instanceof ExportError });
  }
};
