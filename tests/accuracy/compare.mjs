// Judges what run.mjs has recorded, without a browser.
//   node tests/accuracy/compare.mjs <records…>
// Every film is also judged as if all its samples were one frame early, and one late. If that is
// not noticed, a good result means nothing, so it counts as a failure.
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { around, firstPicture, judge, offset } from './reference.mjs';

const cache = join(process.env.ACCURACY_OUT ?? '/tmp', 'frameprint-reference');

/** Prints the verdicts on one film. Returns the number of things that are wrong. */
export async function compare(record) {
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
    samples.push({ time, grid, near, own });
  }
  // The clips made for this test show plain shapes, whose frames are told apart in any colors.
  const strict = film.includes('fixtures');
  const judged = judge(samples, strict).map((verdict, i) => ({
    ...verdict,
    time: samples[i].time,
  }));
  const number = (verdict) => judged.filter((j) => j.verdict === verdict).length;
  const mean = (key) => judged.reduce((sum, j) => sum + j[key], 0) / judged.length;
  const tally = ['right', 'still', 'tone', 'wrong', 'unknown']
    .map((v) => `${v} ${number(v)}`)
    .join(', ');
  console.log(browserName, path, basename(film), `${tally};`, accuracy);
  console.log(
    `  ${info.container} ${info.codec} ${info.width}x${info.height} ${info.rate.toFixed(3)} fps`,
    `${info.duration.toFixed(3)} s, picture ${info.from.toFixed(3)} to ${info.to.toFixed(3)}`,
    `(FFmpeg's clock: ${shift >= 0 ? '+' : ''}${shift.toFixed(3)});`,
    `color error ${mean('error').toFixed(2)}, ${mean('fitted').toFixed(2)} once fitted;`,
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
  const planted = [0, 1, -1].map((by) => offset(samples.map((s) => ({ ...s, own: s.own + by }))));
  const found = planted[0] === 0 && planted[1] === -1 && planted[2] === 1;
  console.log(`   whole film off by ${planted[0]}; planted +1 and -1 read as ${planted.slice(1)}`);
  return wrong.length + (found ? 0 : 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let failures = 0;
  for (const file of process.argv.slice(2)) {
    failures += await compare(JSON.parse(readFileSync(file, 'utf8')));
  }
  process.exitCode = failures ? 1 : 0;
}
