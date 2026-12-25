/// <reference lib="webworker" />
import {
  BlobSource,
  EncodedPacketSink,
  Input,
  type InputVideoTrack,
  Logging,
  LogLevel,
  MATROSKA,
  MP4,
  QTFF,
  VideoSampleSink,
  WEBM,
} from 'mediabunny';
import type { Region } from '../core/color.ts';
import { midpoints } from '../core/sampling.ts';
import { VideoError, videoError } from './errors.ts';
import { completeColors } from './matrix.ts';
import { nameAvc, namingDecoder } from './naming.ts';
import type { FilmInfo, Moment, Reply, Request } from './protocol.ts';
import { Easel, MEASURE_SIDE, type Shown, scanFrames, shrink } from './scan.ts';

declare const self: DedicatedWorkerGlobalScope;

// A file that cannot be read is an answer for the user, not a warning for the console.
Logging.level = LogLevel.Errors;

if (typeof VideoDecoder !== 'undefined') {
  Object.assign(self, { VideoDecoder: namingDecoder(VideoDecoder) });
}

/** Packets looked at to tell the frame rate. */
const RATE_PACKETS = 300;
/**
 * Between samples further apart than this, a key frame may stand in for the exact moment, or a
 * long film would take many minutes: getting to a frame means decoding all since its key frame.
 */
const KEY_FRAME_STEP = 4;
/** How far the key frame may be from the moment, as a part of the distance between two samples. */
const KEY_FRAME_REACH = 0.3;

interface Open {
  input: Input;
  track: InputVideoTrack;
  packets: EncodedPacketSink;
  /** The container time at which the film's own clock reads zero. */
  zero: number;
  info: FilmInfo;
}
let film: Open | undefined;

const METADATA = { metadataOnly: true } as const;

async function open(file: Blob): Promise<FilmInfo> {
  const input = new Input({
    formats: [MP4, QTFF, WEBM, MATROSKA],
    source: new BlobSource(file, { handleUnhandledError: () => undefined }),
  });
  if (!(await input.canRead())) throw videoError('codec');
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw videoError('not-video', 'There is no picture in this file. Choose a video.');
  const config = await track.getDecoderConfig();
  if (config) {
    const { codedWidth = 0, codedHeight = 0, colorSpace } = config;
    const colors = completeColors(colorSpace ?? {}, codedWidth, codedHeight);
    // The library would take every video without a color matrix for high definition.
    const named = { ...config, colorSpace: colors };
    if (colors.matrix === 'smpte170m' && config.codec.startsWith('avc') && config.description) {
      const { description } = config;
      const record = Uint8Array.from(
        ArrayBuffer.isView(description)
          ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
          : new Uint8Array(description),
      );
      named.description = nameAvc(record, colors.fullRange ?? false);
    }
    track.getDecoderConfig = async () => named;
  }
  const tracks = await input.getTracks();
  const starts = await Promise.all(tracks.map((t) => t.getFirstTimestamp()));
  const zero = Math.max(0, Math.min(...starts));
  const [first, last] = [await track.getFirstTimestamp(), await track.computeDuration()];
  const others = await Promise.all(
    tracks.filter((t) => t !== track).map((t) => t.getDurationFromMetadata()),
  );
  const { averagePacketRate } = await track.computePacketStats(RATE_PACKETS, METADATA);
  const info: FilmInfo = {
    container: (await input.getFormat()).name,
    codec: await track.getCodec(),
    width: await track.getDisplayWidth(),
    height: await track.getDisplayHeight(),
    rotation: await track.getRotation(),
    duration: Math.max(last, ...others.map((end) => end ?? 0)) - zero,
    from: Math.max(0, first) - zero,
    to: last - zero,
    rate: averagePacketRate,
    decodable: typeof VideoDecoder !== 'undefined' && (await track.canDecode()),
  };
  film?.input.dispose();
  film = { input, track, packets: new EncodedPacketSink(track), zero, info };
  return info;
}

function opened(): Open {
  if (!film) throw new Error('No film is open.');
  return film;
}

/**
 * A time of the container on the film's own clock. A clip that was cut without encoding it again can
 * open in the middle of a frame, which is then on screen from the beginning.
 */
const onFilm = (timestamp: number) => Math.max(0, timestamp - opened().zero);

/** The frame on screen at `time`: the latest one that does not start after it. */
async function momentAt(time: number): Promise<Moment> {
  const { packets, zero } = opened();
  const at = time + zero;
  const packet =
    (await packets.getPacket(at, METADATA)) ?? (await packets.getFirstPacket(METADATA));
  if (!packet) throw videoError('damaged');
  // The duration of a packet is often missing or rounded, so it serves only the last frame.
  return { start: onFilm(packet.timestamp), end: packet.timestamp + packet.duration - zero };
}

async function moments(count: number, from?: number, to?: number): Promise<Moment[]> {
  const { packets, zero, info } = opened();
  const start = Math.max(info.from, from ?? info.from);
  const length = Math.min(info.to, to ?? info.to) - start;
  const step = length / count;
  const found: Moment[] = [];
  for (const offset of midpoints(length, count)) {
    let moment = await momentAt(start + offset);
    if (step > KEY_FRAME_STEP) {
      const reach = step * KEY_FRAME_REACH;
      const key = await packets.getKeyPacket(start + offset + reach + zero, METADATA);
      if (key && key.timestamp - zero >= start + offset - reach) {
        moment = { start: key.timestamp - zero, end: key.timestamp + key.duration - zero };
      }
    }
    if (moment.start > (found.at(-1)?.start ?? Number.NEGATIVE_INFINITY)) found.push(moment);
  }
  return found;
}

/** Decodes the frames that start at the given times. */
async function* decode(times: readonly number[]): AsyncGenerator<Shown> {
  const { track, zero } = opened();
  // Half a millisecond on: times that went through a file or a message may have been rounded.
  const wanted = times.map((time) => time + zero + 0.0005);
  let index = 0;
  for await (const sample of new VideoSampleSink(track).samplesAtTimestamps(wanted)) {
    if (!sample) throw videoError('damaged');
    try {
      const time = onFilm(sample.timestamp);
      // A decoder that hands out another frame than was asked for must not go unnoticed.
      if (Math.abs(time - (times[index++] as number)) > 0.002) throw videoError('inexact');
      yield {
        time,
        paint: (context, width, height) => sample.draw(context, 0, 0, width, height),
      };
    } finally {
      sample.close();
    }
  }
}

async function still(time: number, crop: Region | null, side: number): Promise<string> {
  const { width, height } = opened().info;
  const easel = new Easel({ width, height }, 8192);
  try {
    for await (const { paint } of decode([time])) {
      easel.read(paint);
      // The crop was found on the smaller canvas of the scan.
      const scale = easel.width / shrink(width, height, MEASURE_SIDE).width;
      const region = crop
        ? { x: crop.x * scale, y: crop.y * scale, w: crop.w * scale, h: crop.h * scale }
        : { x: 0, y: 0, w: easel.width, h: easel.height };
      return await easel.picture(region, side, 0.92);
    }
    throw videoError('damaged');
  } finally {
    easel.release();
  }
}

const post = (reply: Reply) => self.postMessage(reply);

async function answer(request: Request): Promise<unknown> {
  switch (request.kind) {
    case 'open':
      return open(request.args.file);
    case 'moments':
      return moments(request.args.count, request.args.from, request.args.to);
    case 'at':
      return Promise.all(request.args.times.map(momentAt));
    case 'scan': {
      const { times, keepBars, crop: known } = request.args;
      const { crop } = await scanFrames(opened().info, times, decode, {
        keepBars,
        ...(known !== undefined && { crop: known }),
        onFrame: (frame, index) => post({ id: request.id, kind: 'frame', frame, index }),
      });
      return { crop };
    }
    case 'still':
      return still(request.args.time, request.args.crop, request.args.side);
  }
}

self.onmessage = async ({ data: request }: MessageEvent<Request>) => {
  const { id } = request;
  try {
    post({ id, kind: 'done', result: await answer(request) });
  } catch (error) {
    const code = error instanceof VideoError ? error.code : null;
    post({ id, kind: 'failed', code, message: String((error as Error)?.message ?? error) });
  }
};
