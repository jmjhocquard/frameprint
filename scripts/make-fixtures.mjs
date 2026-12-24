// Regenerates the original test clips in tests/fixtures. Requires ffmpeg with libx264 and libvpx-vp9.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../tests/fixtures/', import.meta.url));

// One second each, in this order. tests/e2e/support.ts asserts the same list.
const COLORS = ['c81e1e', '1e8c3c', '1e3cc8', 'e6c832', '141414', 'ebebeb'];

const inputs = (colors) =>
  colors.flatMap((hex) => ['-f', 'lavfi', '-i', `color=c=0x${hex}:s=192x108:r=12:d=1,format=gbrp`]);
const filter = [
  COLORS.map((_, i) => `[${i}:v]`).join(''),
  `concat=n=${COLORS.length}:v=1:a=0,`,
  'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]',
].join('');
const bt709 = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
const ffmpeg = (...args) =>
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { cwd: dir, stdio: 'inherit' });
const cut = ['-filter_complex', filter, '-map', '[v]', ...bt709];
const reel = [...inputs(COLORS), ...cut];
const reversed = [...inputs(COLORS.toReversed()), ...cut];

ffmpeg(
  ...reel,
  '-c:v',
  'libx264',
  '-crf',
  '12',
  '-g',
  '6',
  '-movflags',
  '+faststart',
  'six-colors.mp4',
);
ffmpeg(...reel, '-c:v', 'libvpx-vp9', '-crf', '12', '-b:v', '0', '-g', '6', 'six-colors.webm');
ffmpeg(...reversed, '-c:v', 'libvpx-vp9', '-crf', '12', '-b:v', '0', '-g', '6', 'reversed.webm');
// A live-muxed WebM carries no duration, like the output of MediaRecorder.
ffmpeg(
  ...reel,
  '-c:v',
  'libvpx-vp9',
  '-crf',
  '12',
  '-b:v',
  '0',
  '-g',
  '6',
  '-live',
  '1',
  'no-duration.webm',
);

// Every frame of these has its own color, so a test can tell exactly which frame was read.
// 120 frames in five seconds, one keyframe, and B-frames that are stored out of order.
// tests/e2e/support.ts decodes the same numbering.
const WIDTH = 96;
const HEIGHT = 54;
const LEVELS = [30, 78, 126, 174, 222];
const numbered = Buffer.concat(
  Array.from({ length: 120 }, (_, n) =>
    Buffer.alloc(
      WIDTH * HEIGHT * 3,
      Buffer.from([LEVELS[Math.floor(n / 25)], LEVELS[Math.floor(n / 5) % 5], LEVELS[n % 5]]),
    ),
  ),
);
const encodeNumbered = (...args) =>
  execFileSync(
    'ffmpeg',
    [
      ...['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${WIDTH}x${HEIGHT}`],
      ...['-r', '24', '-i', '-', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p'],
      ...bt709,
      ...args,
    ],
    { cwd: dir, input: numbered, stdio: ['pipe', 'inherit', 'inherit'] },
  );
const h264 = ['-c:v', 'libx264', '-crf', '8', '-g', '250', '-bf', '3', '-sc_threshold', '0'];
encodeNumbered(...h264, '-movflags', '+faststart', 'numbered.mp4');
encodeNumbered('-c:v', 'libvpx-vp9', '-crf', '8', '-b:v', '0', '-g', '250', 'numbered.webm');
// The same clip, with its first picture 1.5 seconds into the timeline.
ffmpeg(
  ...['-itsoffset', '1.5', '-i', 'numbered.mp4', '-c', 'copy', '-avoid_negative_ts', 'disabled'],
  ...['-movflags', '+faststart', 'late-start.mp4'],
);

// MPEG-4 Part 2 video beside AAC audio: the container opens, the picture does not.
ffmpeg(
  ...['-f', 'lavfi', '-i', 'color=c=0xc81e1e:s=192x108:r=12:d=2'],
  ...['-f', 'lavfi', '-i', 'sine=frequency=220:duration=2'],
  ...['-c:v', 'mpeg4', '-c:a', 'aac', '-b:a', '32k', '-shortest', 'unsupported-codec.mp4'],
);
