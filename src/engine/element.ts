import { MAX_DURATION, midpoints } from '../core/sampling.ts';
import { videoError } from './errors.ts';
import type { FilmInfo, Moment } from './protocol.ts';
import type { Shown } from './scan.ts';
import { indexWebm } from './webm.ts';

const LOAD_TIMEOUT = 20_000;
const SEEK_TIMEOUT = 10_000;
/**
 * Longest wait, once a seek has settled, for the browser to present the new frame. Browsers
 * present one after every seek, however late, but not while the page is hidden.
 */
const PRESENT_TIMEOUT = 1000;
const HIDDEN_PRESENT_TIMEOUT = 50;
/** Without a list of the frames, a picture may differ this much from the time asked for. */
const LOOSE = 0.25;

/**
 * Firefox and WebKit answer a seek with the time that was asked for, not with the time of the frame
 * they show. Such an answer proves nothing.
 */
const isEcho = (shown: number, asked: number) => Math.abs(shown - asked) < 1e-4;

/** MediaError 3 is MEDIA_ERR_DECODE; 4 is MEDIA_ERR_SRC_NOT_SUPPORTED. */
const mediaFailure = (video: HTMLVideoElement) =>
  videoError(video.error?.code === 3 ? 'damaged' : 'codec');

/** Resolves on `event`; rejects on a media error, on abort, or after `timeout` ms. */
function waitFor(
  video: HTMLVideoElement,
  event: string,
  timeout: number,
  signal: AbortSignal,
  onTimeout = () => videoError('timeout'),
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

/**
 * Moves to `time` and waits until a frame that `isRight` accepts can be drawn. Returns the time of
 * the frame that was presented last, or `undefined` if the browser does not say, as in a hidden tab.
 */
async function seek(
  video: HTMLVideoElement,
  time: number,
  signal: AbortSignal,
  isRight: (shown: number) => boolean = () => true,
): Promise<number | undefined> {
  const settled = waitFor(video, 'seeked', SEEK_TIMEOUT, signal);
  let shown: number | undefined;
  let handle = 0;
  // `seeked` can fire just before the new frame is ready to draw, which would read the old one.
  const presented = new Promise<void>((resolve) => {
    const onFrame: VideoFrameRequestCallback = (_, { mediaTime }) => {
      shown = mediaTime;
      // Browsers may still announce the frame of an earlier seek. Then the right one follows.
      if (isRight(mediaTime)) resolve();
      else handle = video.requestVideoFrameCallback(onFrame);
    };
    handle = video.requestVideoFrameCallback?.(onFrame) ?? 0;
  });
  video.currentTime = time;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await settled;
    const canWait = !document.hidden && 'requestVideoFrameCallback' in video;
    const late = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, canWait ? PRESENT_TIMEOUT : HIDDEN_PRESENT_TIMEOUT);
    });
    await Promise.race([presented, late]);
  } finally {
    clearTimeout(timer);
    if (handle) video.cancelVideoFrameCallback(handle);
  }
  signal.throwIfAborted();
  return shown;
}

/** Live-muxed WebM reports an infinite length until the player has been sent past its end. */
async function resolveDuration(video: HTMLVideoElement, signal: AbortSignal): Promise<number> {
  if (video.duration === Number.POSITIVE_INFINITY) {
    const unknown = () => videoError('no-duration');
    const settled = waitFor(video, 'seeked', SEEK_TIMEOUT, signal, unknown);
    video.currentTime = 1e9;
    await settled;
    if (!Number.isFinite(video.duration)) throw unknown();
  }
  return Math.min(video.duration, MAX_DURATION + 1);
}

/** Reads a film through a `<video>`, for pictures that the browser decodes in no other way. */
export class ElementReader {
  readonly info: FilmInfo;
  /** False once the browser has shown a frame without saying which one it is. */
  isChecked: boolean;
  private readonly video: HTMLVideoElement;
  private readonly url: string;
  /** How far the clock of the player is ahead of the clock of the film. */
  private readonly offset: number;
  /** Whether the start of every frame is known from the container. */
  private readonly hasTable: boolean;

  private constructor(
    video: HTMLVideoElement,
    url: string,
    offset: number,
    info: FilmInfo,
    hasTable: boolean,
  ) {
    this.video = video;
    this.url = url;
    this.offset = offset;
    this.info = info;
    this.hasTable = hasTable;
    this.isChecked = hasTable && 'requestVideoFrameCallback' in video;
  }

  /** `known` is what the container says, if it could be read. */
  static async open(
    file: File,
    known: FilmInfo | null,
    signal: AbortSignal,
  ): Promise<ElementReader> {
    let source: Blob;
    try {
      source = (await indexWebm(file, signal)) ?? file;
    } catch {
      signal.throwIfAborted();
      throw videoError('unreadable');
    }
    const url = URL.createObjectURL(source);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    // WebKit draws nothing from a video that is not displayed, so it is there but cannot be seen.
    video.ariaHidden = 'true';
    video.style.cssText =
      'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none';
    document.body.append(video);
    try {
      const ready = waitFor(video, 'loadeddata', LOAD_TIMEOUT, signal, () =>
        videoError('timeout', 'The video took too long to open. Try a shorter file.'),
      );
      video.src = url;
      await ready;
      // The container opened and its audio may play, but no picture was decoded.
      if (video.videoWidth === 0) throw videoError('codec');
      const duration = await resolveDuration(video, signal);
      // Not zero: Chromium presents nothing when a seek does not move.
      const asked = 0.001;
      const shown = await seek(video, asked, signal);
      const first = shown === undefined || isEcho(shown, asked) ? null : shown;
      if (known) {
        // Chromium counts from the start of the container, the others from that of the first track.
        const offset = first === null ? 0 : first - known.from;
        return new ElementReader(video, url, offset, known, true);
      }
      const from = first !== null && first < duration ? first : 0;
      const info: FilmInfo = {
        container: file.type.replace(/^video\//, '') || 'video',
        codec: null,
        width: video.videoWidth,
        height: video.videoHeight,
        rotation: 0,
        duration,
        from,
        to: duration,
        rate: 0,
        decodable: false,
      };
      return new ElementReader(video, url, 0, info, false);
    } catch (error) {
      dispose(video, url);
      throw error;
    }
  }

  /** Evenly spread times. Without a list of frames, the times are all there is to go by. */
  moments(count: number, from = this.info.from, to = this.info.to): Moment[] {
    return midpoints(to - from, count).map((t) => ({ start: from + t, end: from + t }));
  }

  /** Shows the frames of the given moments, and refuses any other picture. */
  async *decode(moments: readonly Moment[], signal: AbortSignal): AsyncGenerator<Shown> {
    const { video, offset, hasTable } = this;
    for (const { start, end } of moments) {
      const length = Math.max(0, end - start);
      const reach = hasTable ? Math.max(0.002, length * 0.45) : LOOSE;
      const target = start + offset + length / 2;
      const isRight = (shown: number) =>
        isEcho(shown, target) || Math.abs(shown - offset - start) <= reach;
      let shown = await seek(video, target, signal, isRight);
      // Once more from elsewhere, for decoders that got stuck on a neighbor.
      if (shown !== undefined && !isRight(shown)) {
        await seek(video, Math.max(0, target - 1), signal);
        shown = await seek(video, target, signal, isRight);
      }
      if (shown === undefined || isEcho(shown, target)) this.isChecked = false;
      else if (!isRight(shown)) throw videoError('inexact');
      yield {
        time: start,
        paint: (context, width, height) => context.drawImage(video, 0, 0, width, height),
      };
    }
  }

  close() {
    dispose(this.video, this.url);
  }
}

function dispose(video: HTMLVideoElement, url: string) {
  video.remove();
  video.removeAttribute('src');
  video.load();
  URL.revokeObjectURL(url);
}
