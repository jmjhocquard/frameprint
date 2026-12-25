import type { Region } from '../core/color.ts';
import type { Frame } from '../core/film.ts';
import { MAX_DURATION, MIN_DURATION } from '../core/sampling.ts';
import { ElementReader } from './element.ts';
import { VideoError, videoError } from './errors.ts';
import type { FilmInfo, Moment, Reply, Request, Requests } from './protocol.ts';
import { Easel, MEASURE_SIDE, type Scanned, type ScanOptions, scanFrames } from './scan.ts';

/**
 * How sure the engine is of the frames it read:
 * `exact`: decoded directly, every frame carries its own time;
 * `checked`: read from a video player, which said for every frame which one it showed;
 * `unverified`: read from a video player that could not be checked.
 */
export type Accuracy = 'exact' | 'checked' | 'unverified';

interface Pending {
  resolve: (value: never) => void;
  reject: (reason: unknown) => void;
  onFrame?: ScanOptions['onFrame'] | undefined;
}

/** Talks to the worker. Aborting a call stops the worker; the next call starts another one. */
class WorkerClient {
  private readonly file: File;
  private worker: Worker | null = null;
  private readonly pending = new Map<number, Pending>();
  private lastId = 0;

  constructor(file: File) {
    this.file = file;
  }

  private start(): Worker {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      const call = this.pending.get(data.id);
      if (!call) return;
      if (data.kind === 'frame') return call.onFrame?.(data.frame, data.index);
      this.pending.delete(data.id);
      if (data.kind === 'done') call.resolve(data.result as never);
      else
        call.reject(data.code ? new VideoError(data.code, data.message) : new Error(data.message));
    };
    // The script of the worker could not be loaded, or it broke outside any call.
    worker.onerror = (event) => {
      event.preventDefault();
      this.stop(new Error(event.message || 'The video worker could not be started.'));
    };
    return worker;
  }

  stop(reason: unknown = new Error('The film was closed.')) {
    this.worker?.terminate();
    this.worker = null;
    for (const { reject } of this.pending.values()) reject(reason);
    this.pending.clear();
  }

  async call<K extends keyof Requests>(
    kind: K,
    args: Requests[K]['args'],
    signal?: AbortSignal,
    onFrame?: ScanOptions['onFrame'],
  ): Promise<Requests[K]['result']> {
    signal?.throwIfAborted();
    if (!this.worker) {
      this.worker = this.start();
      if (kind !== 'open') await this.call('open', { file: this.file }, signal);
    }
    const { worker } = this;
    const id = ++this.lastId;
    const abort = () => this.stop(signal?.reason);
    signal?.addEventListener('abort', abort, { once: true });
    try {
      return await new Promise<Requests[K]['result']>((resolve, reject) => {
        this.pending.set(id, { resolve, reject, onFrame });
        worker.postMessage({ id, kind, args } as Request);
      });
    } finally {
      signal?.removeEventListener('abort', abort);
    }
  }
}

/** An open film. It reads from the file again and again, and never changes it. */
export class FilmSource {
  readonly file: File;
  readonly info: FilmInfo;
  private readonly client: WorkerClient | null;
  private reader: ElementReader | null;

  private constructor(
    file: File,
    info: FilmInfo,
    client: WorkerClient | null,
    reader: ElementReader | null,
  ) {
    this.file = file;
    this.info = info;
    this.client = client;
    this.reader = reader;
  }

  get accuracy(): Accuracy {
    if (!this.reader) return 'exact';
    return this.reader.isChecked ? 'checked' : 'unverified';
  }

  /** `path` is for tests: it keeps to one way of decoding. */
  static async open(
    file: File,
    signal: AbortSignal,
    path: 'any' | 'element' | 'worker' = 'any',
  ): Promise<FilmSource> {
    signal.throwIfAborted();
    if (file.type && !file.type.startsWith('video/')) throw videoError('not-video');
    if (file.size === 0) throw videoError('empty');
    // The browser reports a file that has changed or moved only when it is read.
    await file
      .slice(0, 16)
      .arrayBuffer()
      .catch(() => {
        throw videoError('unreadable');
      });
    let client: WorkerClient | null = new WorkerClient(file);
    let reader: ElementReader | null = null;
    try {
      let info: FilmInfo | null = null;
      try {
        info = await client.call('open', { file }, signal);
      } catch (error) {
        signal.throwIfAborted();
        if (path === 'worker') throw error;
        client.stop();
        client = null;
      }
      if (!info?.decodable || path === 'element') {
        if (path === 'worker') throw videoError('codec');
        reader = await ElementReader.open(file, info, signal);
        info = reader.info;
      }
      if (!(info.duration >= MIN_DURATION)) throw videoError('too-short');
      if (info.duration > MAX_DURATION) throw videoError('too-long');
      return new FilmSource(file, info, client, reader);
    } catch (error) {
      client?.stop();
      reader?.close();
      throw error;
    }
  }

  /** Up to `count` evenly spread frames, or all of them if there are fewer. */
  async moments(count: number, signal?: AbortSignal, from?: number, to?: number) {
    if (!this.client) return (this.reader as ElementReader).moments(count, from, to);
    return this.client.call(
      'moments',
      { count, ...(from !== undefined && { from }), ...(to !== undefined && { to }) },
      signal,
    );
  }

  /** The frames on screen at the given times. */
  async at(times: number[], signal?: AbortSignal): Promise<Moment[]> {
    if (!this.client) return times.map((time) => ({ start: time, end: time }));
    return this.client.call('at', { times }, signal);
  }

  /** Goes on with a video element, which may still play a film that a decoder gave up on. */
  private async play(error: unknown, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    try {
      this.reader = await ElementReader.open(this.file, this.info, signal);
    } catch {
      signal.throwIfAborted();
      throw error instanceof VideoError ? error : videoError('damaged');
    }
  }

  async scan(
    moments: readonly Moment[],
    options: ScanOptions & { signal: AbortSignal },
  ): Promise<Scanned> {
    const { signal, keepBars, onFrame, crop: known } = options;
    const own = known !== undefined && { crop: known };
    if (!this.reader) {
      const frames: Frame[] = [];
      const times = moments.map(({ start }) => start);
      try {
        const collect = (frame: Frame, index: number) => {
          // The scan starts over at index 0 if black bars turn out to be part of the picture.
          frames.length = index;
          frames.push(frame);
          onFrame(frame, index);
        };
        const client = this.client as WorkerClient;
        const { crop } = await client.call('scan', { times, keepBars, ...own }, signal, collect);
        return { frames, crop };
      } catch (error) {
        await this.play(error, signal);
      }
    }
    const reader = this.reader as ElementReader;
    const byTime = new Map(moments.map((moment) => [moment.start, moment]));
    return scanFrames(
      this.info,
      moments.map(({ start }) => start),
      (times) =>
        reader.decode(
          times.map((time) => byTime.get(time) as Moment),
          signal,
        ),
      { keepBars, onFrame, ...own },
    );
  }

  /** One frame at up to `side` pixels, without the bars that the scan found. */
  async still(time: number, crop: Region | null, side: number, signal: AbortSignal) {
    if (!this.reader) {
      try {
        return await (this.client as WorkerClient).call('still', { time, crop, side }, signal);
      } catch (error) {
        await this.play(error, signal);
      }
    }
    const reader = this.reader as unknown as ElementReader;
    const easel = new Easel(this.info, MEASURE_SIDE);
    try {
      const [moment] = await this.at([time], signal);
      for await (const { paint } of reader.decode([moment as Moment], signal)) {
        easel.read(paint);
      }
      const whole = { x: 0, y: 0, w: easel.width, h: easel.height };
      return await easel.picture(crop ?? whole, side, 0.92);
    } finally {
      easel.release();
    }
  }

  close() {
    this.client?.stop();
    this.reader?.close();
  }
}
