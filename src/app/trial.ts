import type { PosterDoc } from '../doc/document.ts';
import { createComposer, type Poster } from '../state/poster.ts';
import { designOf, filmOf } from '../state/studio.ts';
import { fonts, studio } from './context.ts';
import { atom } from './ui.ts';

/** Another design that the stage shows for a moment. Nothing of the project changes with it. */
export const trial = atom<{ label: string; poster: Poster } | null>(null);

const compose = createComposer();
let turn = 0;

export function endTrial() {
  turn += 1;
  trial.set(null);
}

export async function tryDesign(label: string, doc: PosterDoc) {
  const mine = ++turn;
  await fonts.prepare(doc);
  const { book } = fonts.getState();
  const film = filmOf(studio.getState());
  // Something else is shown by now, or the pointer has left, or the film is still being read.
  if (mine !== turn || !book || film.expected !== null) return;
  trial.set({ label, poster: compose(doc, film, book) });
}

// Whatever changes the poster ends it, so that nobody edits one that they do not see. That it has
// been saved in the meantime, or that a frame is marked, changes nothing about it.
let [shownDesign, shownFilm] = [designOf(studio.getState()), filmOf(studio.getState())];
studio.subscribe(() => {
  const [design, film] = [designOf(studio.getState()), filmOf(studio.getState())];
  if (design === shownDesign && film === shownFilm) return;
  [shownDesign, shownFilm] = [design, film];
  // Also one that is still waiting for its fonts, which would come from the poster as it was.
  endTrial();
});

/** What a look replaces, as it was before the last look, or else before the last change. */
export function designBefore(): PosterDoc | null {
  const { past, present } = studio.getState().history;
  const { doc, filmId } = present.state;
  const steps = [...past, present];
  const at = steps.findLastIndex(({ label }, i) => i > 0 && label.startsWith('Look '));
  const before = steps[(at > 0 ? at : steps.length - 1) - 1]?.state;
  if (!before || before.filmId !== filmId) return null;
  const { edition, art, paper, palette, type, layout, elements } = before.doc;
  return { ...doc, ...{ edition, art, paper, palette, type, layout, elements } };
}
