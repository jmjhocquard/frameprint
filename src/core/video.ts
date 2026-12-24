import { BUFFER_SIDE, type Frame, measure } from './film.ts';
import { formatTime, MAX_DURATION, MIN_DURATION, sampleTimes } from './sampling.ts';

export type VideoErrorCode =
  | 'not-video'
  | 'empty'
  | 'codec'
  | 'damaged'
  | 'no-duration'
  | 'too-short'
  | 'too-long'
  | 'timeout';

export class VideoError extends Error {
  readonly code: VideoErrorCode;
  constructor(code: VideoErrorCode, message: string) {
    super(message);
    this.name = 'VideoError';
    this.code = code;
  }
}

const LOAD_TIMEOUT = 20_000;
const SEEK_TIMEOUT = 10_000;
/** Longest wait, once a seek has settled, for the browser to present the new frame. */
const PRESENT_GRACE = 50;

const CODEC_MESSAGE =
  "This browser can't decode the picture in this file. Try an H.264 MP4 or a VP9 WebM.";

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

/** Moves to `time` and resolves once its frame can be drawn. */
async function seek(video: HTMLVideoElement, time: number, signal: AbortSignal): Promise<void> {
  const settled = waitFor(video, 'seeked', {
    timeout: SEEK_TIMEOUT,
    signal,
    onTimeout: () =>
      new VideoError(
        'timeout',
        `The video stopped responding at ${formatTime(time)}. Try fewer samples or a shorter file.`,
      ),
  });
  // `seeked` can fire just before the new frame is ready to draw, which would read the old one.
  const presented = new Promise<void>((resolve) => {
    video.requestVideoFrameCallback?.(() => resolve());
  });
  video.currentTime = time;
  await settled;
  await Promise.race([presented, new Promise((resolve) => setTimeout(resolve, PRESENT_GRACE))]);
  signal.throwIfAborted();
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

export interface SampleOptions {
  count: number;
  signal: AbortSignal;
  onStart: (duration: number) => void;
  onFrame: (frame: Frame, index: number) => void;
}

/**
 * Reads `count` evenly spaced frames from a local file. The file is only ever opened
 * through an object URL, which is revoked on success, failure and cancellation alike.
 */
export async function sampleVideo(
  file: File,
  { count, signal, onStart, onFrame }: SampleOptions,
): Promise<{ duration: number; frames: Frame[] }> {
  signal.throwIfAborted();
  if (file.type && !file.type.startsWith('video/')) {
    throw new VideoError('not-video', "That file isn't a video. Choose an MP4 or WebM.");
  }
  if (file.size === 0) throw new VideoError('empty', 'That file is empty. Choose an MP4 or WebM.');

  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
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

    const scale = BUFFER_SIDE / Math.max(video.videoWidth, video.videoHeight);
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Canvas 2D is not available in this browser.');

    const frames: Frame[] = [];
    for (const time of sampleTimes(duration, count)) {
      await seek(video, time, signal);
      context.drawImage(video, 0, 0, width, height);
      const { data } = context.getImageData(0, 0, width, height);
      const frame = measure(time, { width, height, data });
      frames.push(frame);
      onFrame(frame, frames.length - 1);
    }
    return { duration, frames };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
