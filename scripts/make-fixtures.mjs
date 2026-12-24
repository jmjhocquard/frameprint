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
// MPEG-4 Part 2 video beside AAC audio: the container opens, the picture does not.
ffmpeg(
  ...['-f', 'lavfi', '-i', 'color=c=0xc81e1e:s=192x108:r=12:d=2'],
  ...['-f', 'lavfi', '-i', 'sine=frequency=220:duration=2'],
  ...['-c:v', 'mpeg4', '-c:a', 'aac', '-b:a', '32k', '-shortest', 'unsupported-codec.mp4'],
);
