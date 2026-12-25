import { useCallback, useEffect, useRef, useState } from 'react';
import { DEMO_DURATION, DEMO_TITLE } from '../core/demo.ts';
import { createEncoder } from '../core/export.ts';
import { type Frame, sampleDemo, sampleDemoInTurns } from '../core/film.ts';
import { titleFromFile } from '../core/type.ts';
import { VideoError, videoError } from '../engine/errors.ts';
import { FilmSource } from '../engine/source.ts';

export const DEFAULT_SAMPLES = 72;

export interface Film {
  /** `null` for the built-in synthetic demo. */
  file: File | null;
  duration: number;
  frames: Frame[];
  /** Black bars around the picture: left out of every measurement, or kept on request. */
  bars: 'none' | 'left-out' | 'kept';
}

export interface Job {
  /** `null` while the demo is drawn at another sample count. */
  file: File | null;
  total: number;
  /** `null` until the file has been opened. */
  duration: number | null;
  frames: Frame[];
  keepBars: boolean;
  /** The title a new file brings along. */
  newTitle: string | undefined;
}

export interface Notice {
  tone: 'error' | 'info';
  text: string;
}

const demoWith = (frames: Frame[]): Film => ({
  file: null,
  duration: DEMO_DURATION,
  frames,
  bars: 'none',
});

let firstDemo: Film | undefined;
/** What the app opens with. It is drawn once, so going back to it is instant. */
const defaultDemo = (): Film => {
  firstDemo ??= demoWith(sampleDemo(DEFAULT_SAMPLES, createEncoder()));
  return firstDemo;
};

interface Sampler {
  signal: AbortSignal;
  onStart: (duration: number) => void;
  onFrame: (frame: Frame, index: number) => void;
}

async function sample(
  file: File | null,
  { count, keepBars, ...rest }: Sampler & { count: number; keepBars: boolean },
): Promise<Film> {
  if (!file) {
    rest.onStart(DEMO_DURATION);
    return demoWith(await sampleDemoInTurns(count, createEncoder(), rest.signal, rest.onFrame));
  }
  const { signal, onStart, onFrame } = rest;
  const source = await FilmSource.open(file, signal);
  try {
    const { duration } = source.info;
    onStart(duration);
    const moments = await source.moments(count, signal);
    const { frames, crop } = await source.scan(moments, { signal, keepBars, onFrame });
    return { file, duration, frames, bars: keepBars ? 'kept' : crop ? 'left-out' : 'none' };
  } finally {
    source.close();
  }
}

/** Owns the current film and at most one sampling job; the film survives failed jobs. */
export function useFilm() {
  const [film, setFilm] = useState<Film>(defaultDemo);
  const [title, setTitleState] = useState(DEMO_TITLE);
  const [job, setJob] = useState<Job | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  /** Spoken by screen readers when a job succeeds; sighted users see the poster change. */
  const [summary, setSummary] = useState('');
  const controller = useRef<AbortController | null>(null);
  const currentTitle = useRef(DEMO_TITLE);
  /** The film's own title, held while an import shows the new file's name instead. */
  const heldTitle = useRef<string | null>(null);

  const setTitle = useCallback((next: string) => {
    currentTitle.current = next;
    setTitleState(next);
  }, []);

  const restoreTitle = useCallback(() => {
    if (heldTitle.current !== null) setTitle(heldTitle.current);
    heldTitle.current = null;
  }, [setTitle]);

  useEffect(() => () => controller.current?.abort(), []);

  const run = useCallback(
    async (file: File | null, total: number, keepBars: boolean, newTitle?: string) => {
      controller.current?.abort();
      restoreTitle();
      setSummary('');
      const current = new AbortController();
      controller.current = current;
      const isCurrent = () => controller.current === current;
      setNotice(null);
      const start = { file, total, keepBars, newTitle, frames: [] };
      const titleBefore = currentTitle.current;
      setJob({ ...start, duration: null });
      try {
        const result = await sample(file, {
          count: total,
          keepBars,
          signal: current.signal,
          onStart: (duration) => {
            if (!isCurrent()) return;
            setJob({ ...start, duration });
            if (newTitle === undefined) return;
            heldTitle.current = currentTitle.current;
            // A title typed while the file was opening is meant for it.
            if (currentTitle.current === titleBefore) setTitle(newTitle);
          },
          // Sampling can start over, so the index decides what this frame follows.
          onFrame: (frame, index) =>
            isCurrent() &&
            setJob((j) => j && { ...j, frames: [...j.frames.slice(0, index), frame] }),
        });
        if (!isCurrent()) return;
        setFilm(result);
        heldTitle.current = null;
        setSummary(`Sampled ${total} frames from ${file?.name ?? 'the demo'}`);
      } catch (error) {
        if (!isCurrent()) return;
        restoreTitle();
        if (current.signal.aborted) {
          setNotice({
            tone: 'info',
            text: 'Sampling canceled. Your previous poster is unchanged.',
          });
        } else {
          // A film that has been sampled before could be decoded then, so its file has changed.
          // Chromium says so itself; Firefox reads whatever is there now.
          const isChanged =
            newTitle === undefined &&
            error instanceof VideoError &&
            ['codec', 'damaged', 'empty'].includes(error.code);
          const text = isChanged
            ? videoError('unreadable').message
            : error instanceof VideoError
              ? error.message
              : 'This video could not be sampled. Try another MP4 or WebM.';
          setNotice({ tone: 'error', text });
        }
      }
      setJob(null);
    },
    [restoreTitle, setTitle],
  );

  const importFile = useCallback(
    (file: File) => run(file, job?.total ?? film.frames.length, false, titleFromFile(file.name)),
    [run, job, film],
  );

  const setCount = useCallback(
    (count: number) => {
      const isBack = count === film.frames.length;
      if (job) {
        // A new count replaces the running job; the old count of the same film just ends it.
        if (count === job.total) return;
        if (isBack && job.file === film.file && job.keepBars === (film.bars === 'kept')) {
          controller.current?.abort();
          return;
        }
        // Once the new file is open, the title on screen is its own, and may have been edited.
        const isNamed = job.newTitle !== undefined && job.duration !== null;
        const newTitle = isNamed ? currentTitle.current : job.newTitle;
        void run(job.file, count, job.keepBars, newTitle);
      } else if (isBack) return;
      else if (film.file) void run(film.file, count, film.bars === 'kept');
      else if (count === DEFAULT_SAMPLES) setFilm(defaultDemo());
      else void run(null, count, false);
    },
    [run, film, job],
  );

  /** Samples the video again, with its black bars as part of the picture or without them. */
  const setKeepBars = useCallback(
    (keep: boolean) => {
      if (film.file) void run(film.file, film.frames.length, keep);
    },
    [run, film],
  );

  const cancel = useCallback(() => controller.current?.abort(), []);

  /** Puts back an earlier film and title, for undo and redo. */
  const restore = useCallback(
    (nextFilm: Film, nextTitle: string) => {
      setNotice(null);
      setFilm(nextFilm);
      setTitle(nextTitle);
    },
    [setTitle],
  );

  /** Leaves the video, or a running import, and goes back to the demo. */
  const closeVideo = useCallback(() => {
    const running = controller.current;
    controller.current = null;
    running?.abort();
    setJob(null);
    setNotice(null);
    setSummary('');
    // An import over the demo has changed nothing yet, so there is only a title to give back.
    restoreTitle();
    if (film.file === null) return;
    setFilm(defaultDemo());
    setTitle(DEMO_TITLE);
  }, [film, restoreTitle, setTitle]);

  const dismiss = useCallback(() => setNotice(null), []);

  return {
    film,
    job,
    notice,
    summary,
    title,
    setTitle,
    importFile,
    setCount,
    setKeepBars,
    cancel,
    closeVideo,
    restore,
    dismiss,
  };
}
