import { Button } from '@base-ui/react/button';
import { useMemo } from 'react';
import type { Frame } from '../core/film.ts';
import { formatTime } from '../core/sampling.ts';
import { setParam } from '../doc/edit.ts';
import { MOMENT, PICK } from '../poster/compositions/kit.ts';
import { bestPictures } from '../poster/eye.ts';
import type { Poster } from '../state/poster.ts';
import { markedFrame, studio, useDoc, useFilm, usePoster, useStudio } from './context.ts';

/** For artworks that are built around one picture: the best ones of the film to choose from. */
export function PicturePicker() {
  const poster = usePoster();
  const film = useFilm();
  // While a film is read, its best pictures would change with every frame.
  if (!poster?.scene.chosen || film.expected !== null) return null;
  return <Pictures samples={poster.samples} {...poster.scene.chosen} duration={film.duration} />;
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
    studio.edit('Picture', (doc) =>
      setParam(
        composition,
        MOMENT.id,
        index / (samples.length - 1),
      )(setParam(composition, PICK.id, 'hand')(doc)),
    );
  const at = marked ? samples.findIndex((frame) => frame?.time === marked.time) : -1;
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
      <Button className="button quiet" disabled={at < 0 || at === chosen} onClick={() => show(at)}>
        Use the marked frame
      </Button>
    </fieldset>
  );
}
