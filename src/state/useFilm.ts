import { useCallback, useEffect, useRef, useState } from 'react';
import { DEMO_DURATION, DEMO_TITLE } from '../core/demo.ts';
import { createEncoder } from '../core/export.ts';
import { type Frame, sampleDemo } from '../core/film.ts';
import { titleFromFile } from '../core/type.ts';
import { sampleVideo, VideoError } from '../core/video.ts';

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
  file: File;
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

const demoFilm = (count: number): Film => ({
  file: null,
  duration: DEMO_DURATION,
  frames: sampleDemo(count, createEncoder()),
  bars: 'none',
});

/** Owns the current film and at most one sampling job; the film survives failed jobs. */
export function useFilm() {
  const [film, setFilm] = useState<Film>(() => demoFilm(DEFAULT_SAMPLES));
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
    async (file: File, total: number, keepBars: boolean, newTitle?: string) => {
      controller.current?.abort();
      restoreTitle();
      setSummary('');
      const current = new AbortController();
      controller.current = current;
      const isCurrent = () => controller.current === current;
      setNotice(null);
      const start = { file, total, keepBars, newTitle, frames: [] };
      setJob({ ...start, duration: null });
      try {
        const result = await sampleVideo(file, {
          count: total,
          keepBars,
          signal: current.signal,
          onStart: (duration) => {
            if (!isCurrent()) return;
            setJob({ ...start, duration });
            if (newTitle === undefined) return;
            heldTitle.current = currentTitle.current;
            setTitle(newTitle);
          },
          // Sampling can start over, so the index decides what this frame follows.
          onFrame: (frame, index) =>
            isCurrent() &&
            setJob((j) => j && { ...j, frames: [...j.frames.slice(0, index), frame] }),
        });
        if (!isCurrent()) return;
        const { duration, frames, cropped } = result;
        setFilm({
          file,
          duration,
          frames,
          bars: keepBars ? 'kept' : cropped ? 'left-out' : 'none',
        });
        heldTitle.current = null;
        setSummary(`Sampled ${total} frames from ${file.name}`);
      } catch (error) {
        if (!isCurrent()) return;
        restoreTitle();
        if (current.signal.aborted) {
          setNotice({
            tone: 'info',
            text: 'Sampling canceled. Your previous poster is unchanged.',
          });
        } else {
          const text =
            error instanceof VideoError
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
        if (isBack && job.file === film.file) controller.current?.abort();
        else void run(job.file, count, job.keepBars, job.newTitle);
      } else if (isBack) return;
      else if (film.file) void run(film.file, count, film.bars === 'kept');
      else setFilm(demoFilm(count));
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
    setFilm(demoFilm(DEFAULT_SAMPLES));
    heldTitle.current = null;
    setTitle(DEMO_TITLE);
  }, [setTitle]);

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
