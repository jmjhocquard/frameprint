import { Button } from '@base-ui/react/button';
import { useMemo } from 'react';
import type { Frame } from '../core/film.ts';
import { formatTime } from '../core/sampling.ts';
import type { PosterDoc } from '../doc/document.ts';
import { setParam } from '../doc/edit.ts';
import { decide } from '../editor/moments.ts';
import { MOMENT, PICK } from '../poster/compositions/kit.ts';
import { bestPictures } from '../poster/eye.ts';
import { samplesOf } from '../state/film.ts';
import type { Poster } from '../state/poster.ts';
import { filmOf } from '../state/studio.ts';
import { markedFrame, poster, studio, useDoc, useFilm, usePoster, useStudio } from './context.ts';

/** For artworks that are built around one picture: the best ones of the film to choose from. */
export function PicturePicker() {
  const shown = usePoster();
  const film = useFilm();
  // While a film is read, its best pictures would change with every frame.
  if (!shown?.scene.chosen || film.expected !== null) return null;
  return <Pictures samples={shown.samples} {...shown.scene.chosen} duration={film.duration} />;
}

const handPicked = (composition: string, index: number, count: number) => (doc: PosterDoc) =>
  setParam(
    composition,
    MOMENT.id,
    index / Math.max(1, count - 1),
  )(setParam(composition, PICK.id, 'hand')(doc));

/** Puts a frame on the poster. An artwork that is built around one picture takes this one for it. */
export function putOnPoster(time: number) {
  if (!poster.get()?.scene.chosen) {
    studio.setMoment(time, 'always');
    return;
  }
  const film = filmOf(studio.getState());
  studio.edit('Picture', (doc) => {
    const next = decide(time, 'always')(doc);
    const samples = samplesOf(film, next.selection, next.edition);
    const index = samples.findIndex((frame) => frame?.time === time);
    return index < 0 ? next : handPicked(next.art.composition, index, samples.length)(next);
  });
}

function Pictures(props: {
  samples: Poster['samples'];
  index: number;
  aspect: number;
  duration: number;
}) {
  const { samples, index: chosen, aspect, duration } = props;
  const { composition } = useDoc().art;
  const marked = useStudio(markedFrame);
  // The shape of the box moves a little with every margin, and the choice does not.
  const shape = Math.round(aspect * 5) / 5 || 0.2;
  const best = useMemo(() => {
    const frames = samples.filter((frame): frame is Frame => frame !== null);
    return frames.length === samples.length
      ? bestPictures(frames, { duration, aspect: shape }).toSorted((a, b) => a.time - b.time)
      : [];
  }, [samples, duration, shape]);
  if (samples.length < 2 || best.length === 0) return null;

  const show = (index: number) =>
    studio.edit('Picture', handPicked(composition, index, samples.length));
  return (
    <fieldset className="pictures">
      <legend className="field-name">Picture</legend>
      {best.map(({ index, time, focus: [x, y] }) => (
        <Button
          key={index}
          className="picture-option"
          aria-label={`Picture at ${formatTime(time)}`}
          aria-pressed={index === chosen}
          onClick={() => show(index)}
        >
          <img
            src={samples[index]?.picture}
            alt=""
            style={{ objectPosition: `${x * 100}% ${y * 100}%` }}
          />
        </Button>
      ))}
      <Button
        className="button quiet"
        disabled={!marked || marked.time === samples[chosen]?.time}
        onClick={() => marked && putOnPoster(marked.time)}
      >
        Use the marked frame
      </Button>
    </fieldset>
  );
}
