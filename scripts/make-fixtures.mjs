// Makes the original test clips in tests/fixtures. Requires ffmpeg with libx264 and libvpx-vp9.
// `pnpm fixtures` makes all of them; `pnpm fixtures no-index.webm` makes only the ones it names.
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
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
const wanted = process.argv.slice(2);
/** The name of the clip is always the last argument. */
const isWanted = (args) => wanted.length === 0 || wanted.includes(args.at(-1));
const ffmpeg = (...args) =>
  isWanted(args) &&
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
const numbered = (length) =>
  Buffer.concat(
    Array.from({ length }, (_, n) =>
      Buffer.alloc(
        WIDTH * HEIGHT * 3,
        Buffer.from([LEVELS[Math.floor(n / 25) % 5], LEVELS[Math.floor(n / 5) % 5], LEVELS[n % 5]]),
      ),
    ),
  );
const encodeNumbered = (length, ...args) =>
  isWanted(args) &&
  execFileSync(
    'ffmpeg',
    [
      ...['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${WIDTH}x${HEIGHT}`],
      ...['-r', '24', '-i', '-', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p'],
      ...bt709,
      ...args,
    ],
    { cwd: dir, input: numbered(length), stdio: ['pipe', 'inherit', 'inherit'] },
  );
const h264 = ['-c:v', 'libx264', '-crf', '8', '-g', '250', '-bf', '3', '-sc_threshold', '0'];
encodeNumbered(120, ...h264, '-movflags', '+faststart', 'numbered.mp4');
const vp9 = ['-c:v', 'libvpx-vp9', '-crf', '8', '-b:v', '0'];
encodeNumbered(120, ...vp9, '-g', '250', 'numbered.webm');
// Twelve seconds as a browser records them: no length and no index of the four keyframes. The
// numbers start over after 125 frames.
encodeNumbered(290, ...vp9, '-g', '80', '-keyint_min', '80', '-live', '1', 'no-index.webm');
// The same clip, with its first picture 1.5 seconds into the timeline.
ffmpeg(
  ...['-itsoffset', '1.5', '-i', 'numbered.mp4', '-c', 'copy', '-avoid_negative_ts', 'disabled'],
  ...['-movflags', '+faststart', 'late-start.mp4'],
);
// The same clip cut without encoding it again. It opens in the middle of its frame 24, so that one
// starts a little before the clip does.
ffmpeg(
  ...['-ss', '1.02', '-i', 'numbered.mp4', '-c', 'copy', '-movflags', '+faststart', 'trimmed.mp4'],
);
// The same again, but with sound from the start.
ffmpeg(
  ...['-itsoffset', '1.5', '-i', 'numbered.mp4', '-f', 'lavfi', '-i', 'sine=frequency=220'],
  ...['-t', '6.5', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '32k', '-movflags', '+faststart'],
  'late-picture.mp4',
);
// The same frames at an uneven pace: the first sixty last 1/24 s, the others 1/12 s.
ffmpeg(
  ...['-i', 'numbered.mp4', '-vf', "setpts='if(lt(N,60),N,2*N-60)/24/TB'", '-fps_mode', 'vfr'],
  ...[...h264, ...bt709, '-video_track_timescale', '24000', '-movflags', '+faststart'],
  'variable-rate.mp4',
);

// Larger than the small pictures of the app, so that an export has to read it again.
ffmpeg(
  ...['-f', 'lavfi', '-i', 'color=c=0x1e8c3c:s=1280x720:r=12:d=2,format=gbrp'],
  ...['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', ...bt709],
  ...['-c:v', 'libvpx-vp9', '-crf', '12', '-b:v', '0', '-g', '6', 'large.webm'],
);

// The six colors between black bars. In the second clip the picture fills the screen for one
// second near the end, so the bars are part of that film.
const barred = (opensUp) => [
  ...inputs(COLORS),
  ...['-filter_complex', filter.replace('scale=', `${bars(opensUp)},scale=`)],
  ...['-map', '[v]', ...bt709, '-c:v', 'libx264', '-crf', '12', '-g', '6'],
  ...['-movflags', '+faststart'],
];
const bars = (opensUp) =>
  ['0', '92']
    .map(
      (y) =>
        `drawbox=y=${y}:h=16:w=iw:color=black:t=fill${opensUp ? ":enable='not(between(t,5.05,5.45))'" : ''}`,
    )
    .join(',');
ffmpeg(...barred(false), 'letterboxed.mp4');
ffmpeg(...barred(true), 'opens-up.mp4');

// Transparent but for a red block on the left, and after two seconds a blue one on the right.
ffmpeg(
  ...['-f', 'lavfi', '-i', 'color=c=black@0:s=96x54:r=12:d=4,format=yuva444p'],
  ...['-f', 'lavfi', '-i', 'color=c=0xff0000:s=32x54:r=12:d=4,format=yuva444p'],
  ...['-f', 'lavfi', '-i', 'color=c=0x0000ff:s=32x54:r=12:d=4,format=yuva444p'],
  '-filter_complex',
  [
    "[0][1]overlay=0:0:format=yuv444:enable='lt(t,2)'[a]",
    "[a][2]overlay=64:0:format=yuv444:enable='gte(t,2)',format=yuva420p[v]",
  ].join(';'),
  ...['-map', '[v]', ...vp9, '-auto-alt-ref', '0', 'transparent.webm'],
);

// MPEG-4 Part 2 video beside AAC audio: the container opens, the picture does not.
ffmpeg(
  ...['-f', 'lavfi', '-i', 'color=c=0xc81e1e:s=192x108:r=12:d=2'],
  ...['-f', 'lavfi', '-i', 'sine=frequency=220:duration=2'],
  ...['-c:v', 'mpeg4', '-c:a', 'aac', '-b:a', '32k', '-shortest', 'unsupported-codec.mp4'],
);

// Phones store upright films lying on their side, with a note on how to turn them. Turned, this one
// is red above and blue below.
if (wanted.length === 0 || wanted.includes('upright.mp4')) {
  const lying = 'upright-lying.mp4';
  const run = (...args) =>
    execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { cwd: dir, stdio: 'inherit' });
  const half = (color) => ['-f', 'lavfi', '-i', `color=${color}:s=160x180:r=12:d=2`];
  const beside = '[0][1]hstack,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]';
  run(
    ...[...half('0xc81e1e'), ...half('0x1e3cc8'), '-filter_complex', beside, '-map', '[v]'],
    ...[...bt709, '-c:v', 'libx264', '-crf', '12', '-g', '6', lying],
  );
  run(
    '-display_rotation',
    '-90',
    '-i',
    lying,
    '-c',
    'copy',
    '-movflags',
    '+faststart',
    'upright.mp4',
  );
  rmSync(`${dir}${lying}`);
}

// Pure red as old films store it, in BT.601 and without saying so. Read as high definition it would
// be 255, 24, 0.
ffmpeg(
  ...['-f', 'lavfi', '-i', 'color=c=0xff0000:s=192x108:r=12:d=2,format=gbrp'],
  ...['-vf', 'scale=out_color_matrix=bt601:out_range=tv,format=yuv420p'],
  ...['-colorspace', 'unknown', '-color_primaries', 'unknown', '-color_trc', 'unknown'],
  ...['-c:v', 'libx264', '-crf', '12', '-g', '6', '-movflags', '+faststart', 'unnamed-colors.mp4'],
);
