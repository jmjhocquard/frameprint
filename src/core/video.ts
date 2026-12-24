import { findPicture, holds, litRegion } from './bars.ts';
import { measureFrame, type Region } from './color.ts';
import type { Frame } from './film.ts';
import {
  clampSampleCount,
  formatTime,
  MAX_DURATION,
  MAX_SAMPLES,
  MIN_DURATION,
  midpoints,
} from './sampling.ts';
import { indexWebm } from './webm.ts';

export type VideoErrorCode =
  | 'not-video'
  | 'empty'
  | 'unreadable'
  | 'codec'
  | 'damaged'
  | 'no-duration'
  | 'too-short'
  | 'too-long'
  | 'inexact'
  | 'timeout';

export class VideoError extends Error {
  readonly code: VideoErrorCode;
  constructor(code: VideoErrorCode, message: string) {
    super(message);
    this.name = 'VideoError';
    this.code = code;
  }
}

export const UNREADABLE = "This file can't be read. It may have changed or moved. Import it again.";

const LOAD_TIMEOUT = 20_000;
const SEEK_TIMEOUT = 10_000;
/** Frames are measured at full size up to this many pixels on the longest side. */
const MEASURE_SIDE = 1920;
/**
 * Longest side of the pictures that are kept for the filmstrip and the contact sheet, when there
 * are as many as there can be. Fewer pictures are printed larger, so they are kept larger too.
 */
const PICTURE_SIDE = 512;
const PICTURE_QUALITY = 0.88;
/** Frames looked at before sampling starts, to find black bars. */
const PROBES = 8;
/**
 * Longest wait, once a seek has settled, for the browser to present the new frame. Browsers
 * present one after every seek, however late, but not while the page is hidden.
 */
const PRESENT_TIMEOUT = 1000;
const HIDDEN_PRESENT_TIMEOUT = 50;
/**
 * A picture is on screen from its own time on, so none may be later than the time asked for.
 * This allows for rounding, and for the one frame that browsers are sometimes early.
 */
const LATEST = 0.25;

const CODEC_MESSAGE =
  "This browser can't decode the picture in this file. Try an H.264 MP4 or a VP9 WebM.";

/** Better no poster than a black one that looks like a measurement. */
const nothingDrawn = () => new VideoError('codec', CODEC_MESSAGE);

function mediaFailure(video: HTMLVideoElement): VideoError {
  // MediaError 3 is MEDIA_ERR_DECODE; 4 is MEDIA_ERR_SRC_NOT_SUPPORTED.
  return video.error?.code === 3
    ? new VideoError('damaged', 'This video is damaged or incomplete, so it stopped decoding.')
    : new VideoError('codec', CODEC_MESSAGE);
}

/** Resolves on `event`; rejects on a media error, on abort, or after `timeout` ms. */
function waitFor(
  video: HTMLVideoElement,
  event: string,
  { timeout, signal, onTimeout }: Wait,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const settle = (finish: () => void) => () => {
      clearTimeout(timer);
      video.removeEventListener(event, done);
      video.removeEventListener('error', failed);
      signal.removeEventListener('abort', aborted);
      finish();
    };
    const done = settle(resolve);
    const failed = settle(() => reject(mediaFailure(video)));
    const aborted = settle(() => reject(signal.reason));
    const timer = setTimeout(
      settle(() => reject(onTimeout())),
      timeout,
    );
    video.addEventListener(event, done);
    video.addEventListener('error', failed);
    signal.addEventListener('abort', aborted);
    if (signal.aborted) aborted();
    else if (video.error) failed();
  });
}

interface Wait {
  timeout: number;
  signal: AbortSignal;
  onTimeout: () => VideoError;
}

/**
 * Moves to `time`, waits until its frame can be drawn and returns that frame's own time, or
 * `undefined` if the browser does not say, as in a hidden tab.
 */
async function seek(
  video: HTMLVideoElement,
  time: number,
  signal: AbortSignal,
): Promise<number | undefined> {
  const settled = waitFor(video, 'seeked', {
    timeout: SEEK_TIMEOUT,
    signal,
    onTimeout: () =>
      new VideoError(
        'timeout',
        `The video stopped responding at ${formatTime(time)}. Try fewer samples or a shorter file.`,
      ),
  });
  let shown: number | undefined;
  // `seeked` can fire just before the new frame is ready to draw, which would read the old one.
  const presented = new Promise<void>((resolve) => {
    const onFrame: VideoFrameRequestCallback = (_, { mediaTime }) => {
      shown = mediaTime;
      // WebKit may still announce the frame of an earlier seek. If this is one, the right frame
      // follows. If none does, it counts, and is refused for being too late.
      if (mediaTime <= time + LATEST) resolve();
      else video.requestVideoFrameCallback(onFrame);
    };
    video.requestVideoFrameCallback?.(onFrame);
  });
  video.currentTime = time;
  await settled;
  const patience =
    document.hidden || !video.requestVideoFrameCallback ? HIDDEN_PRESENT_TIMEOUT : PRESENT_TIMEOUT;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, patience);
  });
  await Promise.race([presented, late]);
  clearTimeout(timer);
  signal.throwIfAborted();
  return shown;
}

/** Live-muxed WebM reports an infinite length until the player has been sent past its end. */
async function resolveDuration(video: HTMLVideoElement, signal: AbortSignal): Promise<number> {
  if (video.duration === Number.POSITIVE_INFINITY) {
    const unknown = () =>
      new VideoError(
        'no-duration',
        "This video doesn't report its length, so it can't be sampled evenly.",
      );
    const settled = waitFor(video, 'seeked', { timeout: SEEK_TIMEOUT, signal, onTimeout: unknown });
    video.currentTime = 1e9;
    await settled;
    if (!Number.isFinite(video.duration)) throw unknown();
  }
  return video.duration;
}

/**
 * The time of the first picture. Some files start their picture late, and Chromium shows that
 * picture early until then, so sampling from zero would read it again and again.
 */
async function pictureStart(video: HTMLVideoElement, signal: AbortSignal): Promise<number> {
  // Not zero: Chromium presents nothing when a seek does not move.
  const asked = 0.001;
  const shown = (await seek(video, asked, signal)) ?? 0;
  // A start at or past the end would leave nothing to sample.
  return shown > asked && shown < video.duration ? shown : 0;
}

/**
 * How much of the timeline before the picture the browser left out of `duration`. If a whole file
 * starts late, Chromium counts the length from its start but the time from zero, and only
 * corrects the length, step by step, as it is sent towards the end.
 */
async function hiddenStart(
  video: HTMLVideoElement,
  start: number,
  signal: AbortSignal,
): Promise<number> {
  if (start === 0) return 0;
  const { duration } = video;
  const end = start + duration;
  let known = 0;
  while (video.duration > known && known < end) {
    known = video.duration;
    await seek(video, Math.min(known, end), signal);
  }
  const grown = video.duration - duration;
  if (grown <= 0) return 0;
  // The corrected length ends at the last frame's start, not its end, so it falls a frame short.
  return Math.abs(start - grown) < LATEST ? start : grown;
}

/** Copies pictures out of the video, shrunk only if they are larger than `MEASURE_SIDE`. */
class Reader {
  readonly width: number;
  readonly height: number;
  private readonly video: HTMLVideoElement;
  private readonly full: CanvasRenderingContext2D;
  private readonly small: CanvasRenderingContext2D;
  private readonly pictureSide: number;
  /** Whether the browser has drawn anything yet. */
  hasDrawn = false;

  constructor(video: HTMLVideoElement, count: number) {
    const scale = Math.min(1, MEASURE_SIDE / Math.max(video.videoWidth, video.videoHeight));
    this.video = video;
    this.pictureSide = Math.round(PICTURE_SIDE * Math.sqrt(MAX_SAMPLES / count));
    this.width = Math.max(1, Math.round(video.videoWidth * scale));
    this.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = (options?: CanvasRenderingContext2DSettings) => {
      const made = document.createElement('canvas').getContext('2d', options);
      if (!made) throw new Error('Canvas 2D is not available in this browser.');
      return made;
    };
    this.full = context({ willReadFrequently: true });
    this.full.canvas.width = this.width;
    this.full.canvas.height = this.height;
    this.small = context();
  }

  private draw() {
    this.full.drawImage(this.video, 0, 0, this.width, this.height);
    return this.full.getImageData(0, 0, this.width, this.height).data;
  }

  read(): Uint8ClampedArray {
    if (!this.hasDrawn) {
      this.full.clearRect(0, 0, this.width, this.height);
      this.hasDrawn = this.draw().some((value, i) => i % 4 === 3 && value > 0);
    }
    // On black, as players show it, or earlier frames would shine through a transparent video.
    this.full.fillRect(0, 0, this.width, this.height);
    return this.draw();
  }

  /** The given part of the last picture that was read, as a JPEG. */
  picture({ x, y, w, h }: Region): string {
    const scale = Math.min(1, this.pictureSide / Math.max(w, h));
    const { canvas } = this.small;
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    this.small.imageSmoothingQuality = 'high';
    this.small.drawImage(this.full.canvas, x, y, w, h, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', PICTURE_QUALITY);
  }

  release() {
    this.full.canvas.width = 0;
    this.small.canvas.width = 0;
  }
}

export interface SampleOptions {
  count: number;
  /** Measure black bars as part of the picture instead of leaving them out. */
  keepBars?: boolean;
  signal: AbortSignal;
  onStart: (duration: number) => void;
  onFrame: (frame: Frame, index: number) => void;
}

export interface Sampled {
  duration: number;
  frames: Frame[];
  /** Whether black bars were found and left out. */
  cropped: boolean;
}

/** What to open: the file, or for a recording without an index, the file with one added. */
async function openable(file: File, signal: AbortSignal): Promise<Blob> {
  try {
    return (await indexWebm(file, signal)) ?? file;
  } catch {
    signal.throwIfAborted();
    throw new VideoError('unreadable', UNREADABLE);
  }
}

/**
 * Reads `count` evenly spaced frames from a local file. The file is only ever opened
 * through an object URL, which is revoked on success, failure and cancellation alike.
 */
export async function sampleVideo(
  file: File,
  { count, keepBars = false, signal, onStart, onFrame }: SampleOptions,
): Promise<Sampled> {
  signal.throwIfAborted();
  if (file.type && !file.type.startsWith('video/')) {
    throw new VideoError('not-video', "That file isn't a video. Choose an MP4 or WebM.");
  }
  if (file.size === 0) throw new VideoError('empty', 'That file is empty. Choose an MP4 or WebM.');

  const url = URL.createObjectURL(await openable(file, signal));
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  // WebKit draws nothing from a video that is not displayed, so it is there but cannot be seen.
  video.ariaHidden = 'true';
  Object.assign(video.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    width: '1px',
    height: '1px',
    opacity: '0',
    pointerEvents: 'none',
  });
  document.body.append(video);
  let reader: Reader | undefined;
  try {
    const ready = waitFor(video, 'loadeddata', {
      timeout: LOAD_TIMEOUT,
      signal,
      onTimeout: () =>
        new VideoError('timeout', 'The video took too long to open. Try a shorter file.'),
    });
    video.src = url;
    await ready;
    // The container opened and its audio may play, but no picture was decoded.
    if (video.videoWidth === 0) throw new VideoError('codec', CODEC_MESSAGE);

    const duration = await resolveDuration(video, signal);
    if (!(duration >= MIN_DURATION)) {
      throw new VideoError('too-short', 'This video is too short to sample. Use at least 0.2 s.');
    }
    if (duration > MAX_DURATION) {
      throw new VideoError('too-long', 'This video is over six hours long. Use a shorter file.');
    }
    onStart(duration);

    const samples = clampSampleCount(count);
    reader = new Reader(video, samples);
    const { width, height } = reader;
    const whole: Region = { x: 0, y: 0, w: width, h: height };
    const start = await pictureStart(video, signal);
    const hidden = await hiddenStart(video, start, signal);
    const timesFor = (n: number) => midpoints(duration + hidden - start, n).map((t) => t + start);
    /** Reads the picture at `time`, and refuses one that belongs to a later moment. */
    const readAt = async (from: Reader, time: number) => {
      const shown = await seek(video, time, signal);
      if (shown !== undefined && shown > time + LATEST) {
        throw new VideoError(
          'inexact',
          "This browser can't jump to exact moments in this file. Try another browser, or an MP4.",
        );
      }
      return from.read();
    };

    let crop: Region | null = null;
    if (!keepBars) {
      const lit: (Region | null)[] = [];
      for (const time of timesFor(PROBES)) {
        const region = litRegion(await readAt(reader, time), width, height);
        lit.push(region);
        // A picture that reaches all four edges settles it: this film has no bars.
        if (region && region.w === width && region.h === height) break;
      }
      if (!reader.hasDrawn) throw nothingDrawn();
      crop = findPicture(lit, width, height);
    }

    const frames: Frame[] = [];
    const times = timesFor(samples);
    for (let i = 0; i < times.length; i++) {
      const time = times[i] as number;
      const data = await readAt(reader, time);
      if (crop && !holds(crop, litRegion(data, width, height))) {
        // Something is shown where the bars were, so they are part of the picture after all.
        crop = null;
        frames.length = 0;
        i = -1;
        continue;
      }
      const region = crop ?? whole;
      const frame: Frame = {
        time: time - hidden,
        picture: reader.picture(region),
        aspect: region.w / region.h,
        ...measureFrame(data, width, region),
      };
      frames.push(frame);
      onFrame(frame, i);
    }
    if (!reader.hasDrawn) throw nothingDrawn();
    return { duration, frames, cropped: crop !== null };
  } finally {
    reader?.release();
    video.remove();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
