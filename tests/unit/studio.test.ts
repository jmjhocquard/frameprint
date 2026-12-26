import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Frame } from '../../src/core/film.ts';
import { DEFAULT_SELECTION } from '../../src/core/selection.ts';
import { defaultDoc } from '../../src/doc/document.ts';
import { addElement, elementOf, setField, setIn } from '../../src/doc/edit.ts';
import { videoError } from '../../src/engine/errors.ts';
import { DEMO_FACTS, type FilmFacts, MAX_FRAMES, samplesOf } from '../../src/state/film.ts';
import type { FilmReader, WholeOptions } from '../../src/state/reader.ts';
import { adoptFilm, docOf, filmOf, Studio } from '../../src/state/studio.ts';
import { frame, frames } from './support.ts';

/** A reader that waits for the test to say when a film opens, brings frames, and ends. */
class FakeReader implements FilmReader {
  calls: {
    file: File | null;
    options: WholeOptions;
    end: () => void;
    fail: (e: unknown) => void;
  }[] = [];
  extra: Frame[] = [];
  asked: unknown;
  whole(file: File | null, options: WholeOptions) {
    return new Promise<{ facts: FilmFacts; frames: Frame[] }>((resolve, reject) => {
      const facts = file ? this.factsOf(file) : DEMO_FACTS;
      const count = file ? 100 : 120;
      options.signal.addEventListener('abort', () => reject(options.signal.reason));
      const call = {
        file,
        options,
        fail: reject,
        end: () => resolve({ facts, frames: frames(count) }),
      };
      this.calls.push(call);
    });
  }
  factsOf = (file: File): FilmFacts => ({
    ...{ ...DEMO_FACTS, name: file.name, size: file.size, duration: 192 },
  });
  open(file: File) {
    this.last.options.onOpen(this.factsOf(file), 100);
  }
  get last() {
    return this.calls.at(-1) as (typeof this.calls)[number];
  }
  async more(_film: unknown, _file: unknown, wanted: unknown) {
    this.asked = wanted;
    return this.extra;
  }
  async stills() {
    return new Map<number, string>();
  }
}

const file = (name: string, content = name) => new File([content], name, { type: 'video/mp4' });
const turn = () => new Promise((resolve) => setTimeout(resolve));

let reader: FakeReader;
let studio: Studio;
let clock: number;
beforeEach(async () => {
  reader = new FakeReader();
  clock = 0;
  studio = new Studio(reader, () => clock);
  const started = studio.start();
  reader.last.end();
  await started;
});
const title = () => docOf(studio.getState()).fields.title;
const importAll = async (f: File) => {
  const done = studio.importFile(f);
  reader.open(f);
  reader.last.end();
  await done;
};

describe('the studio', () => {
  it('opens with the demo, read completely and with nothing to save or undo', () => {
    const state = studio.getState();
    expect(filmOf(state)).toMatchObject({ name: null, expected: null });
    expect(filmOf(state).traits).toHaveLength(120);
    expect(state.history.past).toHaveLength(0);
    expect(state.project.status).toBe('new');
  });

  it('tells its listeners about every change, and not about none', () => {
    let calls = 0;
    const stop = studio.subscribe(() => calls++);
    studio.edit('Title', setField('title', 'A'));
    studio.edit('Title', setField('title', 'A'));
    studio.select([]);
    studio.mark(null);
    expect(calls).toBe(1);
    stop();
    studio.edit('Title', setField('title', 'B'));
    expect(calls).toBe(1);
  });

  it('takes a message about the poster away with the next change, and keeps any other', () => {
    studio.notify('info', 'As it is now', undefined, true);
    studio.edit('Title', setField('title', 'Low Light Ferry'));
    expect(studio.getState().notice?.text).toBe('As it is now');
    studio.edit('Title', setField('title', 'A'));
    expect(studio.getState().notice).toBeNull();
    studio.notify('info', 'Something else');
    studio.edit('Title', setField('title', 'B'));
    expect(studio.getState().notice?.text).toBe('Something else');
  });

  it('joins the letters of a title into one step', () => {
    for (const text of ['N', 'Ni', 'Nig', 'Night']) {
      clock += 100;
      studio.edit('Edit title', setField('title', text), 'title');
    }
    studio.undo();
    expect(title()).toBe('Low Light Ferry');
    studio.redo();
    expect(title()).toBe('Night');
    expect(studio.getState().project.status).toBe('unsaved');
  });

  it('makes one step of a drag, even if the pointer rests for a while', () => {
    const move = (margin: number) => studio.edit('Margin', setIn('layout', { margin }), 'margin');
    move(0.06);
    studio.hold();
    move(0.07);
    clock += 60_000;
    move(0.08);
    studio.settle();
    move(0.09);
    expect(studio.getState().history.past).toHaveLength(3);
    studio.undo();
    expect(docOf(studio.getState()).layout.margin).toBe(0.08);
    studio.undo();
    expect(docOf(studio.getState()).layout.margin).toBe(0.06);
  });
});

describe('importing a film', () => {
  it('shows it while it is read and keeps the design', async () => {
    studio.edit('Artwork', setIn('art', { composition: 'rings' }));
    studio.edit('Director', setField('director', 'A. Person'));
    studio.edit('Samples', setIn('selection', { count: 10, from: 5, excluded: [3] }));
    const film = file('night_ferry-1080p.mp4');
    const done = studio.importFile(film);
    expect(studio.getState().job).toMatchObject({ kind: 'import', total: null });
    expect(title()).toBe('Low Light Ferry');

    reader.open(film);
    reader.last.options.onFrame(frame(0), 0);
    const state = studio.getState();
    expect(state.job).toMatchObject({ total: 100, done: 1 });
    expect(filmOf(state)).toMatchObject({ name: film.name, expected: 100 });
    expect(title()).toBe('Night Ferry');
    // What was said about the old film does not fit the new one.
    expect(docOf(state).fields.director).toBe('');
    expect(docOf(state).selection).toEqual({ ...DEFAULT_SELECTION, count: 10 });
    expect(docOf(state).art.composition).toBe('rings');
    expect(samplesOf(filmOf(state), docOf(state).selection, 2)).toHaveLength(10);

    reader.last.end();
    await done;
    expect(studio.getState().job).toBeNull();
    expect(filmOf(studio.getState())).toMatchObject({ expected: null });
    expect(filmOf(studio.getState()).frames).toHaveLength(100);
    expect(studio.getState().summary).toContain('100 moments');
  });

  it('lets go of colors and an order that belonged to the old film', () => {
    const doc = defaultDoc('Old');
    const palette = { order: 'custom', fixed: ['#112233', null], arranged: [1, 2] } as const;
    const next = adoptFilm({ ...doc, palette: { ...doc.palette, ...palette } }, 'New', 1);
    expect(next.palette).toEqual({ ...doc.palette, order: 'light', fixed: [], arranged: [] });
    const byHue = { ...doc, palette: { ...doc.palette, order: 'hue' as const } };
    expect(adoptFilm(byHue, 'New', 1).palette.order).toBe('hue');
  });

  it('keeps a title that was typed while the file was opening', async () => {
    const film = file('a.mp4');
    const done = studio.importFile(film);
    studio.edit('Title', setField('title', 'My own'));
    reader.open(film);
    reader.last.end();
    await done;
    expect(title()).toBe('My own');
    studio.undo();
    expect(filmOf(studio.getState()).name).toBeNull();
    expect(title()).toBe('My own');
  });

  it.each(['cancel', 'undo'] as const)('goes back to the poster before it on %s', async (way) => {
    studio.edit('Title', setField('title', 'Before'));
    const before = studio.getState();
    const film = file('a.mp4');
    const done = studio.importFile(film);
    reader.open(film);
    reader.last.options.onFrame(frame(0), 0);
    studio.edit('Paper', setIn('layout', { margin: 0.1 }));
    studio[way]();
    await done;
    const after = studio.getState();
    expect(after.history).toBe(before.history);
    expect(after.films).toBe(before.films);
    expect(after.job).toBeNull();
    expect(after.notice?.tone).toBe('info');
  });

  it.each(['cancel', 'fail'] as const)('keeps a new name of the project on %s', async (way) => {
    studio.edit('Title', setField('title', 'Before'));
    studio.setProject({ status: 'saved' });
    const film = file('a.mp4');
    const done = studio.importFile(film);
    reader.open(film);
    studio.setProject({ name: 'Mine', status: 'unsaved' });
    if (way === 'cancel') studio.cancel();
    else reader.last.fail(videoError('damaged'));
    await done;
    expect(title()).toBe('Before');
    expect(studio.getState().project).toMatchObject({ name: 'Mine', status: 'unsaved' });
  });

  it('leaves nothing to save when it is canceled over the untouched demo', async () => {
    const before = studio.getState().project;
    const film = file('a.mp4');
    const done = studio.importFile(film);
    reader.open(film);
    expect(studio.getState().project.status).toBe('unsaved');
    studio.cancel();
    await done;
    expect(studio.getState().project).toBe(before);
    expect(before.status).toBe('new');
  });

  it('keeps the poster and says why if a file cannot be read', async () => {
    const before = studio.getState().history;
    const done = studio.importFile(file('a.mp4'));
    reader.last.fail(videoError('codec'));
    await done;
    expect(studio.getState().history).toBe(before);
    expect(studio.getState().notice).toMatchObject({ tone: 'error' });
    expect(studio.getState().notice?.text).toContain("can't decode");
  });

  it('takes the last of several files', async () => {
    const [a, b] = [file('first.mp4'), file('second.mp4')];
    const one = studio.importFile(a);
    reader.open(a);
    const two = studio.importFile(b);
    reader.open(b);
    reader.last.end();
    await Promise.all([one, two]);
    expect(title()).toBe('Second');
    studio.undo();
    expect(title()).toBe('Low Light Ferry');
    expect(studio.getState().notice).toBeNull();
  });

  it('finishes the demo if an import interrupted it', async () => {
    const fresh = new FakeReader();
    const early = new Studio(fresh);
    const started = early.start();
    const done = early.importFile(file('a.mp4'));
    await started;
    fresh.last.fail(videoError('codec'));
    await done;
    expect(fresh.last.file).toBeNull();
    fresh.last.end();
    await turn();
    expect(filmOf(early.getState()).expected).toBeNull();
  });

  it('measures the same video again without touching the design', async () => {
    const film = file('a.mp4');
    await importAll(film);
    studio.edit('Title', setField('title', 'Mine'));
    const { doc } = studio.getState().history.present.state;
    const done = studio.setKeepBars(true);
    expect(reader.last.options.keepBars).toBe(true);
    reader.open(film);
    reader.last.end();
    await done;
    expect(docOf(studio.getState())).toBe(doc);
  });

  it('measures moments again that were added by hand', async () => {
    const film = file('a.mp4');
    await importAll(film);
    reader.extra = [frame(1, { time: 33.4 })];
    await studio.addMoment(33.4);
    const { id } = studio.getState().project;
    const done = studio.setKeepBars(true);
    reader.open(film);
    reader.last.end();
    await done;
    expect(reader.asked).toEqual({ times: [33.4] });
    const times = filmOf(studio.getState()).frames.map(({ time }) => time);
    expect(times).toContain(33.4);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(studio.getState().project.id).toBe(id);
  });

  it('moves pictures on the poster to the same part of the new film', async () => {
    studio.edit('Add', (doc) => addElement(doc, { kind: 'picture', time: 48 }).doc);
    await importAll(file('a.mp4'));
    // The demo is 96 seconds long, the film 192.
    expect(elementOf(docOf(studio.getState()), 'picture-1')).toMatchObject({ time: 96 });
  });

  it('forgets films that undo can no longer reach', async () => {
    for (let i = 0; i < 6; i++) await importAll(file(`${i}.mp4`));
    const state = studio.getState();
    expect(Object.keys(state.films).length).toBeLessThanOrEqual(4);
    expect(state.files.size).toBeLessThanOrEqual(4);
    while (studio.getState().history.past.length > 0) studio.undo();
    expect(filmOf(studio.getState())).toBeDefined();
  });
});

describe('moments', () => {
  const selection = () => docOf(studio.getState()).selection;

  it('are always used, never used, or released', () => {
    studio.setMoment(5, 'always');
    expect(selection().included).toEqual([5]);
    studio.setMoment(5, 'never');
    expect(selection()).toMatchObject({ included: [], excluded: [5] });
    studio.setMoment(5, 'auto');
    expect(selection()).toMatchObject({ included: [], excluded: [] });
  });

  it('stay out of another poster that undo went back to while they were read', async () => {
    await importAll(file('ferry.mp4'));
    let arrive: (found: Frame[]) => void = () => undefined;
    reader.more = () =>
      new Promise((resolve) => {
        arrive = resolve;
      });
    const reading = studio.addMoment(33.38);
    studio.undo();
    arrive([frame(1, { time: 33.4 })]);
    await reading;
    expect(filmOf(studio.getState()).name).toBeNull();
    expect(selection().included).toEqual([]);
    studio.redo();
    expect(filmOf(studio.getState()).frames).toHaveLength(101);
  });

  it('do not keep the demo from being drawn to its end', async () => {
    studio = new Studio(reader, () => clock);
    void studio.start();
    await importAll(file('ferry.mp4'));
    let arrive: (found: Frame[]) => void = () => undefined;
    reader.more = () =>
      new Promise((resolve) => {
        arrive = resolve;
      });
    const reading = studio.addMoment(33.38);
    studio.undo();
    expect(filmOf(studio.getState())).toMatchObject({ name: null, expected: 120 });
    const calls = reader.calls.length;
    arrive([frame(1, { time: 33.4 })]);
    await reading;
    expect(reader.calls).toHaveLength(calls + 1);
    reader.last.end();
    await vi.waitFor(() => expect(filmOf(studio.getState()).expected).toBeNull());
  });

  it('come back when one that was swapped for another is asked for by its time', async () => {
    const own = filmOf(studio.getState()).frames[20]?.time as number;
    const other = filmOf(studio.getState()).frames[21]?.time as number;
    studio.edit('Swap frame', setIn('selection', { replaced: [[own, other]] }));
    expect(await studio.addMoment(own)).toBe(own);
    expect(selection()).toMatchObject({ included: [own], replaced: [] });
  });

  it('are left out together with the frame that they were swapped for', () => {
    studio.edit(
      'Swap',
      setIn('selection', {
        replaced: [
          [5, 6],
          [20, 21],
        ],
        included: [5],
      }),
    );
    studio.setMoment(6, 'never');
    expect(selection()).toMatchObject({ included: [], excluded: [5, 6], replaced: [[20, 21]] });
  });

  it('are read from the film if they are not there yet', async () => {
    reader.extra = [frame(1, { time: 33.4 })];
    expect(await studio.addMoment(33.38)).toBe(33.4);
    expect(reader.asked).toEqual({ times: [33.38] });
    expect(selection().included).toEqual([33.4]);
    expect(filmOf(studio.getState()).frames).toHaveLength(121);
    reader.asked = null;
    await studio.addMoment(33.4);
    expect(reader.asked).toBeNull();
  });

  it('say when none was added, because something else is being read', async () => {
    let arrive: (found: Frame[]) => void = () => undefined;
    reader.more = () =>
      new Promise((resolve) => {
        arrive = resolve;
      });
    const first = studio.addMoment(33.38);
    expect(await studio.addMoment(50.5)).toBeNull();
    arrive([frame(1, { time: 33.4 })]);
    expect(await first).toBe(33.4);
    expect(selection().included).toEqual([33.4]);
  });

  it('have a limit', async () => {
    reader.extra = Array.from({ length: MAX_FRAMES }, (_, i) =>
      frame(i, { time: i / 1000 + 0.005 }),
    );
    reader.extra = reader.extra.map((f, i) => ({ ...f, time: 0.5 + i * 0.01 }));
    await studio.readMore({ from: 0, to: 10, count: MAX_FRAMES }, 'Read closer');
    expect(filmOf(studio.getState()).frames).toHaveLength(120);
    expect(studio.getState().notice?.text).toContain('at most');
  });

  it('need the file of a stored film, and only that one', async () => {
    const film = file('a.mp4');
    await importAll(film);
    const stored = filmOf(studio.getState());
    const { project } = studio.getState();
    const other = new Studio(reader);
    other.open({ ...project, status: 'saved' }, docOf(studio.getState()), stored);
    await other.addMoment(3.3);
    expect(other.getState().notice?.text).toContain('from the video');
    expect(other.reconnect(file('b.mp4', 'something longer'))).toBe(false);
    // The app imports it in its own way, which makes room for the new film.
    const taken: File[] = [];
    const wrong = file('b.mp4', 'something longer');
    other.reconnect(wrong, (one) => taken.push(one));
    other.getState().notice?.action?.run();
    expect(taken).toEqual([wrong]);
    expect(other.reconnect(film)).toBe(true);
    reader.extra = [frame(1, { time: 3.3 })];
    await other.addMoment(3.3);
    expect(filmOf(other.getState()).frames).toHaveLength(101);
  });
});
