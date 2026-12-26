import { type FilmFacts, isDemo } from '../state/film.ts';
import { readProject } from '../state/projects.ts';
import { COMPACT, LOW } from '../ui/useMedia.ts';
import { keeper, studio } from './context.ts';
import { leaveFor } from './leave.ts';
import { atom, catchFocus, dialog, focusFilm, foldFilmPanel } from './ui.ts';

/**
 * A film that anybody may use, as a project that was made with the app. The file holds frames and
 * their colors, but not the video. `scripts/make-demos.mjs` writes it and its preview.
 */
export interface OpenFilm {
  id: string;
  title: string;
  year: number;
  /** The credit that the makers ask for, as it stands on the poster. */
  credit: string;
  /** Where the makers say what may be done with their film. */
  terms: string;
  /** The video that the frames were read from, by which the film is recognized. */
  video: { name: string; size: number; address: string };
}

/** All of the Blender Foundation, under the Creative Commons Attribution 3.0 license. */
export const OPEN_FILMS: readonly OpenFilm[] = [
  {
    ...{ id: 'sintel', title: 'Sintel', year: 2010 },
    credit: '© copyright Blender Foundation | www.sintel.org',
    terms: 'https://durian.blender.org/sharing/',
    video: {
      ...{ name: 'Sintel.2010.720p.mkv', size: 673_935_402 },
      address: 'https://download.blender.org/demo/movies/Sintel.2010.720p.mkv.zip',
    },
  },
  {
    ...{ id: 'big-buck-bunny', title: 'Big Buck Bunny', year: 2008 },
    credit: '© copyright 2008, Blender Foundation / www.bigbuckbunny.org',
    terms: 'https://peach.blender.org/about/',
    video: {
      ...{ name: 'BigBuckBunny_640x360.m4v', size: 121_283_919 },
      address:
        'https://download.blender.org/peach/bigbuckbunny_movies/BigBuckBunny_640x360.m4v.zip',
    },
  },
  {
    ...{ id: 'tears-of-steel', title: 'Tears of Steel', year: 2012 },
    credit: '(CC) Blender Foundation | mango.blender.org',
    terms: 'https://mango.blender.org/sharing/',
    video: {
      ...{ name: 'tears_of_steel_720p.mov', size: 372_178_639 },
      address: 'https://download.blender.org/demo/movies/ToS/tears_of_steel_720p.mov',
    },
  },
];

/** The film of the list that is open, whether it came from there or from the user's own copy. */
export const openFilmOf = ({ name, size }: FilmFacts): OpenFilm | undefined =>
  OPEN_FILMS.find(({ video }) => video.name === name && video.size === size);

/** Whether the film is one to try things with, instead of one that somebody brought along. */
export const isForTrying = (film: FilmFacts): boolean => isDemo(film) || !!openFilmOf(film);

const addressOf = (id: string, ending: string) =>
  `${import.meta.env.BASE_URL}demos/${id}.${ending}`;
export const previewOf = ({ id }: OpenFilm) => addressOf(id, 'jpg');

/** The film that is on its way. */
export const loadingFilm = atom<string | null>(null);

/** What is open, and whether a film is being read into it. */
function workNow() {
  const state = studio.getState();
  return [state.project.id, state.history.present.state.filmId, state.job !== null].join();
}

/**
 * Opens a film of the list. Like the drawn demo, it is kept only once something has changed. On a
 * slow connection the user may have gone on with something else, and then it is only offered.
 */
export async function tryFilm({ id, title }: OpenFilm): Promise<void> {
  if (loadingFilm.get()) return;
  loadingFilm.set(id);
  const work = workNow();
  try {
    const response = await fetch(addressOf(id, 'json'));
    if (!response.ok) throw new Error(`Status ${response.status}`);
    const project = readProject(await response.text());
    const show = () => {
      if (dialog.get() === 'projects') dialog.set(null);
      return leaveFor(async (isForced) => {
        await keeper.take(project, isForced, 'new');
        studio.announce(`${title} is open`);
        // On a small screen the list stands where the film and its poster have to be seen.
        if (matchMedia(COMPACT).matches || matchMedia(LOW).matches) foldFilmPanel();
        catchFocus(focusFilm);
      });
    };
    const isFree = dialog.get() === null || dialog.get() === 'projects';
    if (isFree && workNow() === work) await show();
    else {
      studio.notify('info', `${title} has arrived.`, { label: 'Open it', run: () => void show() });
    }
  } catch {
    studio.notify('error', `${title} could not be loaded. Check your connection and try again.`, {
      label: 'Try again',
      run: () => {
        const film = OPEN_FILMS.find((other) => other.id === id);
        if (film) void tryFilm(film);
      },
    });
  } finally {
    if (loadingFilm.get() === id) loadingFilm.set(null);
  }
}
