import { FilmSource } from '../../src/engine/source.ts';

/** Runs the engine of the app on the chosen file, for run.mjs to compare with FFmpeg. */
async function read(count: number, path: 'worker' | 'element') {
  const file = (document.querySelector('#file') as HTMLInputElement).files?.[0] as File;
  const { signal } = new AbortController();
  const t0 = performance.now();
  const film = await FilmSource.open(file, signal, path);
  const t1 = performance.now();
  const moments = await film.moments(count, signal);
  const t2 = performance.now();
  const { frames, crop } = await film.scan(moments, { signal, keepBars: true, onFrame() {} });
  const t3 = performance.now();
  const { info, accuracy } = film;
  film.close();
  return {
    ...{ info, accuracy, crop, moments },
    ms: { open: t1 - t0, moments: t2 - t1, scan: t3 - t2 },
    frames: frames.map(({ time, grid }) => ({ time, grid })),
  };
}

/** The pictures of single moments, for detail.mjs to compare in every detail. */
async function look(times: number[], path: 'worker' | 'element') {
  const file = (document.querySelector('#file') as HTMLInputElement).files?.[0] as File;
  const { signal } = new AbortController();
  const film = await FilmSource.open(file, signal, path);
  const moments = await film.at(times, signal);
  const { frames } = await film.scan(moments, { signal, keepBars: true, onFrame() {} });
  const { info } = film;
  film.close();
  return { info, moments, frames: frames.map(({ time, picture }) => ({ time, picture })) };
}
Object.assign(window, { read, look });
