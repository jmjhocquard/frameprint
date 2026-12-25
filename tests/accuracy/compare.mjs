// Judges what run.mjs has recorded, without a browser.
//   node tests/accuracy/compare.mjs [--plant <frames>] <records…>
// `--plant` says of every sample that it is a frame further on than it is, to see that a mistake
// of that size is found.
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { around, firstPicture, judge } from './reference.mjs';

const cache = join(process.env.ACCURACY_OUT ?? '/tmp', 'frameprint-reference');

/** Prints the verdicts on one film. Returns the number of samples that are not shown to be right. */
export async function compare(record, planted = 0) {
  const { browserName, path, film, info, accuracy, ms, moments, frames } = record;
  // The first picture is the same one for both, but not always its time: FFmpeg moves it to zero
  // if the edit list leaves a gap before it. So frames are matched by their distance from it.
  const shift = (await firstPicture(film)) - info.from;
  const samples = [];
  for (const [i, { time, grid }] of frames.entries()) {
    const { start, end } = moments[i];
    const at = time + shift;
    const near = await around(film, at, Math.max(0.02, end - start) * 3.4, cache);
    const own = near?.findIndex((frame) => Math.abs(frame.time - at) < 0.0015) ?? -1;
    samples.push({ time, grid, near, own: own < 0 ? own : own + planted });
  }
  const judged = judge(samples).map((verdict, i) => ({ ...verdict, time: samples[i].time }));
  const number = (verdict) => judged.filter((j) => j.verdict === verdict).length;
  const mean = (key) => judged.reduce((sum, j) => sum + j[key], 0) / judged.length;
  const tally = ['right', 'still', 'wrong', 'unknown'].map((v) => `${v} ${number(v)}`).join(', ');
  console.log(browserName, path, basename(film), `${tally};`, accuracy);
  console.log(
    `  ${info.container} ${info.codec} ${info.width}x${info.height} ${info.rate.toFixed(3)} fps`,
    `${info.duration.toFixed(3)} s, picture ${info.from.toFixed(3)} to ${info.to.toFixed(3)}`,
    `(FFmpeg's clock: ${shift >= 0 ? '+' : ''}${shift.toFixed(3)});`,
    `color error ${mean('raw').toFixed(2)}, ${mean('error').toFixed(2)} once fitted;`,
    Object.entries(ms)
      .map(([name, value]) => `${name} ${Math.round(value)} ms`)
      .join(', '),
  );
  const wrong = judged.filter(({ verdict }) => verdict === 'wrong' || verdict === 'unknown');
  if (wrong.length) {
    const listed = wrong.slice(0, 12).map(({ time, verdict, steps, error }) => {
      const what = verdict === 'wrong' ? `${steps} (${error.toFixed(2)})` : 'no reference';
      return `${time.toFixed(3)}: ${what}`;
    });
    console.log('  ', listed.join('  '));
  }
  return wrong.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  const planted = files[0] === '--plant' ? Number(files.splice(0, 2)[1]) : 0;
  let failures = 0;
  for (const file of files) {
    failures += await compare(JSON.parse(readFileSync(file, 'utf8')), planted);
  }
  process.exitCode = failures ? 1 : 0;
}
