import { DEMO_TITLE } from '../core/demo.ts';
import type { Frame } from '../core/film.ts';
import { DEFAULT_SELECTION, indexAt } from '../core/selection.ts';
import { titleFromFile } from '../core/title.ts';
import { withoutOwnColors } from '../doc/colors.ts';
import { defaultDoc, type Element, emptyFields, type PosterDoc } from '../doc/document.ts';
import { setIn } from '../doc/edit.ts';
import { VideoError, videoError } from '../engine/errors.ts';
import {
  completeFilm,
  DEMO_FACTS,
  type FilmFacts,
  type FilmScan,
  isDemo,
  MAX_FRAMES,
  mergeFrames,
  partialFilm,
  SCAN_SIZE,
} from './film.ts';
import {
  begin,
  commit,
  type History,
  redo,
  redoLabel,
  settle,
  states,
  undo,
  undoLabel,
} from './history.ts';
import type { FilmReader, StillRequest, Wanted } from './reader.ts';

/** What undo goes back to: the document, and which film it is about. */
export interface Design {
  doc: PosterDoc;
  filmId: string;
}

export interface Job {
  kind: 'import' | 'more';
  /** What is being read, for the reader of the screen. */
  name: string;
  done: number;
  /** `null` until the file has been opened. */
  total: number | null;
}

export interface Notice {
  /** Rises, so that the same words twice are two notices. */
  id: number;
  tone: 'error' | 'info';
  text: string;
  action?: { label: string; run: () => void };
}

export interface Project {
  id: string;
  /** `null` takes the title of the poster. */
  name: string | null;
  createdAt: number;
  /** `new` until there is something worth keeping. */
  status: 'new' | 'unsaved' | 'saved' | 'failed';
}

export interface StudioState {
  history: History<Design>;
  films: Readonly<Record<string, FilmScan>>;
  /** Files of this session by the film that was read from them. They are never stored. */
  files: ReadonlyMap<string, File>;
  selected: readonly string[];
  /** The time of the moment that is being looked at. */
  marked: number | null;
  job: Job | null;
  notice: Notice | null;
  /** Spoken by screen readers when a job ends well. Everyone else sees the poster change. */
  summary: string;
  project: Project;
}

export const designOf = (state: StudioState): Design => state.history.present.state;
export const docOf = (state: StudioState): PosterDoc => designOf(state).doc;
export const filmOf = (state: StudioState): FilmScan =>
  state.films[designOf(state).filmId] as FilmScan;
export const fileOf = (state: StudioState): File | null =>
  state.files.get(designOf(state).filmId) ?? null;
/** Whether more can be read from the film: always from the demo, from a video only with its file. */
export const canRead = (state: StudioState): boolean =>
  isDemo(filmOf(state)) || fileOf(state) !== null;
export const selectedElements = (state: StudioState): Element[] =>
  docOf(state).elements.filter(({ id }) => state.selected.includes(id));

/** Films that undo can still reach are kept, but no more than this many at a time. */
const MAX_FILMS = 4;
/** Frames come faster than posters can be drawn, so they are shown in groups, in milliseconds. */
const SHOW_EVERY = 120;

/** What a new film changes in a poster: everything that spoke of the old one. */
export function adoptFilm(doc: PosterDoc, title: string, scale: number): PosterDoc {
  const { mode, count, least } = doc.selection;
  const { skipDark, skipFlat, skipRepeats, skipCredits } = doc.selection;
  return {
    ...doc,
    fields: { ...emptyFields(), title },
    selection: {
      ...DEFAULT_SELECTION,
      // Moments picked by hand were those of the old film.
      ...{ mode: mode === 'manual' ? 'even' : mode, count, least },
      ...{ skipDark, skipFlat, skipRepeats, skipCredits },
    },
    palette: withoutOwnColors(doc.palette),
    elements: doc.elements.map((e) => (e.kind === 'picture' ? { ...e, time: e.time * scale } : e)),
  };
}

const newProject = (now: number): Project => ({
  ...{ id: crypto.randomUUID(), name: null, createdAt: now, status: 'new' },
});

/**
 * Everything the app knows while it runs. It is not tied to the interface, which only reads the
 * state and calls these methods. State is never changed in place.
 */
export class Studio {
  private state: StudioState;
  private readonly listeners = new Set<() => void>();
  private readonly reader: FilmReader;
  private readonly now: () => number;
  private running: { controller: AbortController; undo: () => void } | null = null;
  private notices = 0;
  /** Stores the open project. Whoever keeps projects sets it. */
  keep: (() => Promise<unknown>) | null = null;
  /** Whether a pointer is held down, so that everything until it is let go is one change. */
  private isHeld = false;

  constructor(reader: FilmReader, now: () => number = () => Date.now()) {
    this.reader = reader;
    this.now = now;
    this.state = {
      history: begin<Design>({ doc: defaultDoc(DEMO_TITLE), filmId: 'demo' }),
      films: { demo: partialFilm('demo', DEMO_FACTS, [], 120) },
      files: new Map(),
      ...{ selected: [], marked: null, job: null, notice: null, summary: '' },
      project: newProject(now()),
    };
  }

  getState = (): StudioState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(change: Partial<StudioState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  /* Editing */

  /** Makes a change that can be undone. Changes with the same `key` in a row are one step. */
  edit = (label: string, recipe: (doc: PosterDoc) => PosterDoc, key: string | null = null) => {
    const { doc, filmId } = designOf(this.state);
    const next = recipe(doc);
    if (next === doc) return;
    this.commit({ doc: next, filmId }, label, key);
  };

  private commit(design: Design, label: string, key: string | null = null) {
    const { open } = this.state.history;
    const at = this.isHeld && open ? open.at : this.now();
    const history = commit(this.state.history, design, { label, key, at });
    this.set({ ...this.trimmed(history), project: this.touched() });
  }

  private touched(): Project {
    const { project } = this.state;
    return project.status === 'unsaved' ? project : { ...project, status: 'unsaved' };
  }

  /** Forgets films that nothing leads to any more, and steps that lead to too many of them. */
  private trimmed(history: History<Design>): Pick<StudioState, 'history' | 'films' | 'files'> {
    const { films, files } = this.state;
    let kept = history;
    const idsOf = (h: History<Design>) => new Set(states(h).map(({ filmId }) => filmId));
    while (idsOf(kept).size > MAX_FILMS && kept.past.length > 0) {
      kept = { ...kept, past: kept.past.slice(1) };
    }
    const ids = idsOf(kept);
    if (Object.keys(films).every((id) => ids.has(id))) return { history: kept, films, files };
    return {
      history: kept,
      films: Object.fromEntries(Object.entries(films).filter(([id]) => ids.has(id))),
      files: new Map([...files].filter(([id]) => ids.has(id))),
    };
  }

  /** Joins all changes of one thing until `settle`, however long they take. */
  hold = () => {
    this.settle();
    this.isHeld = true;
  };
  /** Ends a change that came in many small steps, such as a drag. */
  settle = () => {
    this.isHeld = false;
    const history = settle(this.state.history);
    if (history !== this.state.history) this.set({ history });
  };

  undo = () => this.travel(undo, 'Undone', undoLabel);
  redo = () => this.travel(redo, 'Redone', redoLabel);

  private travel(
    move: (history: History<Design>) => History<Design>,
    did: string,
    labelOf: (history: History<Design>) => string | null,
  ) {
    // While a film is being imported, there is nothing to go back to but the poster before it.
    if (this.state.job?.kind === 'import') return this.cancel();
    const history = move(this.state.history);
    if (history === this.state.history) return;
    const label = labelOf(this.state.history)?.toLowerCase();
    const summary = `${did}: ${label ?? 'last change'}`;
    this.set({ history, project: this.touched(), notice: null, summary });
    this.resume();
  }

  /** An import can interrupt the drawing of the demo. It goes on when the demo is back. */
  private resume() {
    if (filmOf(this.state).id === 'demo') void this.start();
  }

  select = (ids: readonly string[]) => {
    const { selected } = this.state;
    if (ids.length === selected.length && ids.every((id, i) => id === selected[i])) return;
    this.set({ selected: ids });
  };

  mark = (time: number | null) => {
    if (time !== this.state.marked) this.set({ marked: time });
  };

  /* Messages */

  notify = (tone: Notice['tone'], text: string, action?: Notice['action']) => {
    this.set({ notice: { id: ++this.notices, tone, text, ...(action && { action }) } });
  };
  dismiss = () => {
    if (this.state.notice) this.set({ notice: null });
  };
  announce = (summary: string) => this.set({ summary });

  /* Films */

  /** Draws the demo that the app opens with. */
  start = async (): Promise<void> => {
    const film = this.state.films.demo;
    if (!film || film.expected === null || this.running) return;
    const controller = new AbortController();
    const run = { controller, undo: () => undefined };
    this.running = run;
    try {
      const { frames } = await this.reader.whole(null, {
        ...{ count: SCAN_SIZE, keepBars: false, signal: controller.signal },
        onOpen: () => undefined,
        onFrame: this.shower('demo', DEMO_FACTS, film.expected),
      });
      this.setFilm(completeFilm('demo', DEMO_FACTS, frames));
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      if (this.running === run) this.running = null;
    }
  };

  private setFilm(film: FilmScan) {
    // Undo may have forgotten it in the meantime.
    if (this.state.films[film.id]) {
      this.set({ films: { ...this.state.films, [film.id]: film } });
    }
  }

  /** Collects frames as they come and shows them a few at a time. */
  private shower(id: string, facts: FilmFacts, expected: number) {
    const frames: Frame[] = [];
    let shown = Number.NEGATIVE_INFINITY;
    return (frame: Frame, index: number) => {
      frames.length = Math.min(frames.length, index);
      frames.push(frame);
      const now = performance.now();
      if (now - shown < SHOW_EVERY && frames.length < expected) return;
      shown = now;
      const film = this.state.films[id];
      if (!film || film.expected === null) return;
      const { job } = this.state;
      this.set({
        films: { ...this.state.films, [id]: partialFilm(id, facts, [...frames], expected) },
        ...(job && { job: { ...job, done: frames.length } }),
      });
    };
  }

  importFile = (file: File): Promise<void> =>
    this.afterKeeping(() => this.read(file, false, 'Import film'));

  /** Another film begins another project, so the last changes of this one are stored first. */
  private afterKeeping(go: () => Promise<void>): Promise<void> {
    const { project, job } = this.state;
    const isNeeded = project.status === 'unsaved' && !job && !isDemo(filmOf(this.state));
    return isNeeded && this.keep ? this.keep().then(go, go) : go();
  }

  /** Reads the video again, with its black bars as part of the picture or without them. */
  setKeepBars = (keepBars: boolean): Promise<void> => {
    const file = fileOf(this.state);
    if (!file) return Promise.resolve();
    return this.read(file, keepBars, keepBars ? 'Keep black bars' : 'Leave out black bars');
  };

  /** Goes back to the demo with the same design. */
  closeFilm = (): Promise<void> => {
    if (this.state.job?.kind === 'import') this.cancel();
    if (isDemo(filmOf(this.state))) return Promise.resolve();
    return this.afterKeeping(() => this.read(null, false, 'Close film'));
  };

  private stop() {
    this.running?.controller.abort();
    this.running = null;
  }

  cancel = () => {
    const { running } = this;
    if (!running || !this.state.job) return;
    const { kind } = this.state.job;
    this.stop();
    running.undo();
    this.set({ job: null });
    this.notify(
      'info',
      kind === 'import' ? 'Import canceled. Your previous poster is back.' : 'Reading canceled.',
    );
    this.resume();
  };

  private async read(file: File | null, keepBars: boolean, label: string): Promise<void> {
    if (this.running) {
      const { running } = this;
      this.stop();
      if (this.state.job) running.undo();
    }
    const before = designOf(this.state);
    const old = filmOf(this.state);
    // The same video again: only its bars are measured in another way.
    const isAgain = file !== null && fileOf(this.state) === file;
    const id = crypto.randomUUID();
    const controller = new AbortController();
    /** What the poster was when the film took its place. */
    let replaced: Partial<StudioState> = {};
    let projectThen: Project | null = null;
    /** Whether the film got a project of its own, because there was one for the film before it. */
    let isNext = false;
    const undo = () => {
      let { project } = this.state;
      if (projectThen) {
        // It can have been renamed or duplicated in the meantime. That stays.
        const isSame = project.id === projectThen.id && project.name === projectThen.name;
        project = isSame || isNext ? projectThen : { ...project, status: 'unsaved' };
      }
      this.set({ ...replaced, project });
    };
    const run = { controller, undo };
    this.running = run;
    const isCurrent = () => this.running === run;
    const name = file?.name ?? 'the demo';
    this.set({ job: { kind: 'import', name, done: 0, total: null }, notice: null, summary: '' });
    const titleAtStart = before.doc.fields.title;
    let show: (frame: Frame, index: number) => void = () => undefined;
    try {
      const { facts, frames } = await this.reader.whole(file, {
        ...{ count: SCAN_SIZE, keepBars, signal: controller.signal },
        onOpen: (facts, expected) => {
          if (!isCurrent()) return;
          const { history, films, files, project, marked } = this.state;
          replaced = { history, films, files, marked };
          projectThen = project;
          isNext = !isAgain && !isDemo(filmOf(this.state));
          const { doc } = designOf(this.state);
          // A title typed while the file was opening is meant for it.
          const typed = doc.fields.title;
          const title =
            typed !== titleAtStart ? typed : file ? titleFromFile(file.name) : DEMO_TITLE;
          const adopted = isAgain ? doc : adoptFilm(doc, title, facts.duration / old.duration);
          this.state = {
            ...this.state,
            films: { ...this.state.films, [id]: partialFilm(id, facts, [], expected) },
            files: file ? new Map(this.state.files).set(id, file) : this.state.files,
            job: { kind: 'import', name, done: 0, total: expected },
            marked: null,
            project: isNext ? newProject(this.now()) : project,
          };
          show = this.shower(id, facts, expected);
          this.commit({ doc: adopted, filmId: id }, label);
        },
        onFrame: (frame, index) => isCurrent() && show(frame, index),
      });
      if (!isCurrent()) return;
      let film = completeFilm(id, facts, frames);
      if (isAgain) {
        // Moments that were added later are part of the poster too.
        const missing = old.frames
          .map(({ time }) => time)
          .filter((time) => !frames.some((frame) => Math.abs(frame.time - time) <= 0.002))
          .slice(0, MAX_FRAMES - frames.length);
        if (missing.length > 0) {
          const more = await this.reader.more(film, file, { times: missing }, controller.signal);
          if (!isCurrent()) return;
          film = completeFilm(id, facts, mergeFrames(frames, more));
        }
      }
      this.running = null;
      this.setFilm(film);
      this.set({ job: null, summary: `Read ${film.frames.length} moments from ${name}` });
      if (isNext && projectThen) {
        const { name: given, status } = projectThen as Project;
        const title = given ?? (before.doc.fields.title || 'Untitled');
        if (status === 'saved') this.notify('info', `“${title}” is kept as a project of its own.`);
      }
    } catch (error) {
      if (!isCurrent()) return;
      this.running = null;
      run.undo();
      this.set({ job: null });
      this.notify('error', messageOf(error, isAgain));
      this.resume();
    }
  }

  /**
   * Reads further moments of the film and adds them to those that are there. `then` changes the
   * document once they have arrived, and gets the times they really have.
   */
  readMore = async (
    wanted: Wanted,
    label: string,
    then: (doc: PosterDoc, times: number[]) => PosterDoc = (doc) => doc,
  ): Promise<void> => {
    const film = filmOf(this.state);
    const file = fileOf(this.state);
    if (this.state.job || film.expected !== null) return;
    if (!canRead(this.state)) {
      this.notify('info', 'More can only be read from the video. Choose it in the film panel.');
      return;
    }
    const controller = new AbortController();
    const run = { controller, undo: () => undefined };
    this.running = run;
    const total = 'times' in wanted ? wanted.times.length : wanted.count;
    this.set({
      job: { kind: 'more', name: film.name ?? 'the demo', done: 0, total },
      ...{ notice: null, summary: '' },
    });
    try {
      const found = await this.reader.more(film, file, wanted, controller.signal);
      if (this.running !== run) return;
      this.running = null;
      const known = this.state.films[film.id];
      if (!known) {
        this.set({ job: null });
        return this.resume();
      }
      const frames = mergeFrames(known.frames, found);
      const added = frames.length - known.frames.length;
      if (frames.length > MAX_FRAMES) {
        this.set({ job: null });
        this.notify('info', `A film can have at most ${MAX_FRAMES} moments. None were added.`);
        return this.resume();
      }
      this.set({
        job: null,
        films: { ...this.state.films, [film.id]: completeFilm(film.id, known, frames) },
        summary: `Read ${added} more ${added === 1 ? 'moment' : 'moments'}`,
        project: this.touched(),
      });
      if (added === 0 && !('times' in wanted)) {
        this.notify('info', 'Every frame in this part has been read already.');
      }
      // Undo can have gone back to another film, whose poster has no use for these times.
      if (filmOf(this.state).id !== film.id) return this.resume();
      this.edit(label, (doc) =>
        then(
          doc,
          found.map(({ time }) => time),
        ),
      );
    } catch (error) {
      if (this.running !== run) return;
      this.running = null;
      this.set({ job: null });
      this.notify('error', messageOf(error, true));
      this.resume();
    }
  };

  /** Large pictures of some moments. Those that cannot be read are left out. */
  stills = async (
    wanted: readonly StillRequest[],
    signal: AbortSignal,
    onStill?: (done: number) => void,
  ): Promise<Map<number, string>> => {
    const film = filmOf(this.state);
    if (!canRead(this.state) || wanted.length === 0) return new Map();
    return this.reader.stills(film, fileOf(this.state), wanted, signal, onStill);
  };

  /**
   * Gives a film its file back, after a project was opened without it. Another video is not taken,
   * because its moments would not fit.
   */
  reconnect = (file: File): boolean => {
    const film = filmOf(this.state);
    if (file.size !== film.size) {
      this.notify(
        'error',
        `That isn't the file this project was made from: ${film.name}. Import it as a new film instead.`,
        { label: 'Import as new film', run: () => void this.importFile(file) },
      );
      return false;
    }
    this.set({ files: new Map(this.state.files).set(film.id, file), notice: null });
    this.announce('The video is connected again.');
    return true;
  };

  /* Projects */

  /** Shows a stored or imported project in place of the current one. */
  open = (project: Project, doc: PosterDoc, film: FilmScan) => {
    this.stop();
    const files = new Map([...this.state.files].filter(([id]) => id === film.id));
    this.set({
      history: begin({ doc, filmId: film.id }),
      films: { [film.id]: film },
      ...{ files, project, selected: [], marked: null, job: null, notice: null, summary: '' },
    });
  };

  /** Starts over with the demo and the usual design. */
  create = async (): Promise<void> => {
    this.stop();
    const { demo } = this.state.films;
    this.set({
      history: begin({ doc: defaultDoc(DEMO_TITLE), filmId: 'demo' }),
      films: { demo: demo ?? partialFilm('demo', DEMO_FACTS, [], 120) },
      ...{ files: new Map(), selected: [], marked: null, job: null, notice: null, summary: '' },
      project: newProject(this.now()),
    });
    await this.start();
  };

  setProject = (change: Partial<Project>) =>
    this.set({ project: { ...this.state.project, ...change } });

  /* Moments */

  /** Shows a moment for sure, or never, or leaves it to the mode again. */
  setMoment = (time: number, use: 'always' | 'never' | 'auto') => {
    const label = { always: 'Include frame', never: 'Exclude frame', auto: 'Release frame' }[use];
    this.edit(label, (doc) => {
      const { included, excluded, replaced } = doc.selection;
      const isSame = (a: number, b: number) => Math.abs(a - b) <= 0.002;
      // A frame that came by a swap goes together with the one it stands for, or that one would
      // bring it back.
      const swaps = use === 'never' ? replaced.filter(([, shown]) => isSame(shown, time)) : [];
      const times = [time, ...swaps.map(([chosen]) => chosen)];
      const without = (all: readonly number[]) =>
        all.filter((t) => !times.some((own) => isSame(own, t)));
      const joined = (all: readonly number[]) => [...without(all), ...times].sort((a, b) => a - b);
      return setIn('selection', {
        included: use === 'always' ? joined(included) : without(included),
        excluded: use === 'never' ? joined(excluded) : without(excluded),
        ...(swaps.length > 0 && { replaced: replaced.filter((pair) => !swaps.includes(pair)) }),
      })(doc);
    });
  };

  /** Takes over the moments in use now, so that each of them can be changed by hand. */
  pickByHand = (times: readonly number[]) =>
    this.edit(
      'Pick frames by hand',
      setIn('selection', {
        ...{ mode: 'manual', included: [...times].sort((a, b) => a - b), excluded: [] },
        ...{ replaced: [] },
      }),
    );

  /**
   * Adds the frame at a time that may not have been read yet. Returns the time it really has, or
   * `null` if there is none or another film is being read.
   */
  addMoment = async (time: number): Promise<number | null> => {
    const include = (at: number) => (doc: PosterDoc) => {
      const { included, excluded } = doc.selection;
      return setIn('selection', {
        included: [...new Set([...included, at])].sort((a, b) => a - b),
        excluded: excluded.filter((t) => Math.abs(t - at) > 0.002),
      })(doc);
    };
    const { frames } = filmOf(this.state);
    const known = indexAt(frames, time);
    if (known >= 0) {
      const { time: at } = frames[known] as Frame;
      this.edit('Add frame', include(at));
      return at;
    }
    const added: number[] = [];
    await this.readMore({ times: [time] }, 'Add frame', (doc, times) => {
      added.push(...times);
      return times.reduce((next, at) => include(at)(next), doc);
    });
    return added[0] ?? null;
  };
}

function messageOf(error: unknown, isKnown: boolean): string {
  if (!(error instanceof VideoError)) {
    return 'This video could not be read. Try another MP4 or WebM.';
  }
  // A film that has been read before could be decoded then, so its file has changed since.
  // Chromium says so itself; Firefox reads whatever is there now.
  const isChanged = isKnown && ['codec', 'damaged', 'empty'].includes(error.code);
  return isChanged ? videoError('unreadable').message : error.message;
}
