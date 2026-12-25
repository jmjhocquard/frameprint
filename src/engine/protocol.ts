import type { Region } from '../core/color.ts';
import type { Frame } from '../core/film.ts';
import type { VideoErrorCode } from './errors.ts';

/** What the container says about a film. Times are in seconds. */
export interface FilmInfo {
  /** Such as `MP4` or `WebM`. */
  container: string;
  /** Such as `avc` or `vp9`, or `null` for one that is not known. */
  codec: string | null;
  /** Of the upright picture, with square pixels. */
  width: number;
  height: number;
  /** Clockwise, in degrees. It has been applied to `width` and `height`. */
  rotation: number;
  /** Running time, from the start of the first track to the end of the last. */
  duration: number;
  /** When the first picture appears, and when the last one ends. */
  from: number;
  to: number;
  /** Mean number of pictures per second over the first few hundred. */
  rate: number;
  /** Whether this browser says it can decode the picture outside a video element. */
  decodable: boolean;
}

/** One frame: when it appears, and when the next one does. */
export interface Moment {
  start: number;
  end: number;
}

export interface Requests {
  open: { args: { file: Blob }; result: FilmInfo };
  /** The frames nearest to evenly spread times, without repeats. */
  moments: { args: { count: number; from?: number; to?: number }; result: Moment[] };
  /** The frames on screen at the given times. */
  at: { args: { times: number[] }; result: Moment[] };
  scan: {
    args: { times: number[]; keepBars: boolean; crop?: Region | null };
    result: { crop: Region | null };
  };
  still: { args: { time: number; crop: Region | null; side: number }; result: string };
}

export type Request = {
  [K in keyof Requests]: { id: number; kind: K; args: Requests[K]['args'] };
}[keyof Requests];

export type Reply =
  | { id: number; kind: 'frame'; frame: Frame; index: number }
  | { id: number; kind: 'done'; result: unknown }
  | { id: number; kind: 'failed'; code: VideoErrorCode | null; message: string };
