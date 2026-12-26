import { Button } from '@base-ui/react/button';
import { Collapsible } from '@base-ui/react/collapsible';
import { Menu } from '@base-ui/react/menu';
import { useLayoutEffect } from 'react';
import type { Frame } from '../../core/film.ts';
import { formatTime } from '../../core/sampling.ts';
import type { Trait } from '../../core/scan.ts';
import { modeChange, ORDERS, type Order, orderSamples } from '../../editor/moments.ts';
import { isDemo } from '../../state/film.ts';
import { canRead, fileOf } from '../../state/studio.ts';
import { Icon } from '../../ui/Icon.tsx';
import { COMPACT, LOW, useMedia } from '../../ui/useMedia.ts';
import { studio, useDoc, useFilm, useStudio } from '../context.ts';
import { isForTrying, openFilmOf } from '../demos.ts';
import { AddByTime, editSelection, ModePicker, Span, useSamples } from '../FilmTools.tsx';
import { NumberInput, Section, Toggle } from '../fields.tsx';
import { chooseFile, importFilm, VIDEO_TYPES } from '../files.ts';
import { TryFilms, VideoLink } from '../TryFilms.tsx';
import { catchFocus, focusBeside, focusFilm, focusStage } from '../ui.ts';

const ACCURACY = {
  exact: 'Frames were found by the times that are written in the file.',
  checked: 'The browser found the frames, and their times agree with the file.',
  unverified: 'This browser does not say which frame it shows, so times can be off by a frame.',
} as const;

const connect = () =>
  void chooseFile(VIDEO_TYPES).then((chosen) => chosen && studio.reconnect(chosen));

/**
 * The way to a film of your own, and films to try before that. On a small screen they come before
 * the film strip until a film has been chosen. From then on, the strip says how far it has been read.
 */
export function Begin({ isAbove }: { isAbove: boolean }) {
  const film = useFilm();
  const isOwn = useStudio(fileOf) !== null;
  const [isCompact, isLow] = [useMedia(COMPACT), useMedia(LOW)];
  const isOpening = useStudio((state) => state.job?.kind === 'import');
  if (isAbove !== ((isCompact || isLow) && isDemo(film) && !isOpening)) return null;
  // Somebody who brought the video along is not trying things any more.
  if (isOwn || !isForTrying(film)) return null;
  return <Beginning current={openFilmOf(film)?.id} />;
}

function Beginning({ current }: { current: string | undefined }) {
  // It goes once a film is chosen, and with it the button that was pressed. Only then the keyboard
  // needs another place: a menu that closes meanwhile finds its own.
  useLayoutEffect(
    () => () => {
      const held = document.activeElement;
      if (!held?.closest('.panel')) return;
      catchFocus(() => {
        if (held.isConnected) return;
        const cancel = document.querySelector<HTMLElement>('.film-bar .job .button');
        if (cancel) cancel.focus();
        // A film to try is there at once, and the list has moved below it.
        else focusFilm();
        // Another panel can be open by now, and the film hidden with this one.
        catchFocus(focusStage);
      });
    },
    [],
  );
  return (
    <>
      <Section title="Your film">
        <Button className="button primary" onClick={() => void importFilm()}>
          <Icon name="FilmStrip" size={16} /> Import film
        </Button>
        <p className="secondary">
          MP4, MOV, WebM or MKV, up to six hours long. It is read here, in this browser, and never
          uploaded.
        </p>
      </Section>
      <Section title="Or try one of these">
        <TryFilms current={current} />
      </Section>
    </>
  );
}

/** Which film is open, and the way to another one. */
function OpenFilm() {
  const film = useFilm();
  const file = useStudio(fileOf);
  const isReadable = useStudio(canRead);
  const isBusy = useStudio((state) => state.job !== null);
  const { name, width, height, duration, rate, coding, accuracy, keepBars, crop } = film;
  const known = openFilmOf(film);
  if (isDemo(film)) {
    return (
      <Section title="Low Light Ferry">
        <p className="secondary">
          The film that is open now: a short one, drawn by Frameprint to try things with.
        </p>
      </Section>
    );
  }
  return (
    <Section title={known ? `${known.title}, ${known.year}` : (name ?? 'Film')}>
      <p className="secondary number">{formatTime(duration)}</p>
      {known && (
        <p className="secondary">
          <a href={known.terms} target="_blank" rel="noreferrer">
            {known.credit}
          </a>
        </p>
      )}
      {/* This one is a warning, and not just a detail. */}
      {accuracy === 'unverified' && <p className="secondary">{ACCURACY.unverified}</p>}
      {(crop || keepBars) && file && (
        <Toggle
          label="Black bars are part of the picture"
          value={keepBars}
          disabled={isBusy}
          onChange={(keep) => void studio.setKeepBars(keep)}
        />
      )}
      {!isReadable && (
        <p className="secondary">
          {known ? (
            <>
              To read more frames, or to export sharp pictures, choose the video here.{' '}
              <VideoLink film={known} />
            </>
          ) : (
            'The video itself is never stored. Choose it again to read more frames, or to export sharp pictures.'
          )}
        </p>
      )}
      <div className="row">
        {!isReadable && (
          <Button className={known ? 'button' : 'button primary'} onClick={connect}>
            {known ? 'Choose the video' : 'Choose the video again'}
          </Button>
        )}
        {(!known || file) && (
          <Button className="button" onClick={() => void importFilm()}>
            Import another
          </Button>
        )}
      </div>
      <Collapsible.Root>
        <Collapsible.Trigger className="section-trigger secondary">
          File details <Icon name="CaretDown" size={12} />
        </Collapsible.Trigger>
        <Collapsible.Panel className="file-details secondary">
          <p className="number">
            {width} × {height}
            {rate > 0 && `, ${Number(rate.toFixed(2))} pictures per second`}, {coding}
          </p>
          {accuracy !== 'unverified' && <p>{ACCURACY[accuracy]}</p>}
        </Collapsible.Panel>
      </Collapsible.Root>
    </Section>
  );
}

/** Another shuffle each time, without the same one twice in a row. */
let shuffles = 0;

function OrderMenu({ samples }: { samples: readonly Frame[] }) {
  const { selection, art } = useDoc();
  const choose = (value: Order) => {
    const order = orderSamples(samples, value, art.method, ++shuffles);
    editSelection('Order of frames', { order });
  };
  return (
    <Menu.Root>
      <Menu.Trigger className="button quiet">
        Order{selection.order && <span className="secondary"> changed</span>}
        <Icon name="CaretDown" size={12} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="positioner" sideOffset={6} collisionPadding={8}>
          <Menu.Popup className="menu">
            {ORDERS.map(({ value, label }) => (
              <Menu.Item key={value} className="menu-item" onClick={() => choose(value)}>
                {label}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** How the frames of the poster are chosen from all that were read. */
function ChooseFrames({ samples }: { samples: readonly Frame[] }) {
  const { expected } = useFilm();
  const { selection } = useDoc();
  const isReading = expected !== null;
  const isByHand = selection.mode === 'manual';
  return (
    <Section title="Frames on the poster">
      <ModePicker
        samples={samples}
        disabled={isReading}
        onChange={(mode) => {
          // By hand begins with what is there, instead of an empty poster.
          if (mode === 'manual') studio.pickByHand(samples.map(({ time }) => time));
          else editSelection('Choose frames', modeChange(selection.mode, mode));
        }}
      />
      <div className="count">
        {isByHand ? (
          <span className="number secondary">{samples.length} frames</span>
        ) : (
          <>
            <NumberInput
              label="Frames"
              value={selection.count}
              isWhole
              {...{ min: 1, max: 240, step: 1 }}
              onChange={(count) => editSelection('Number of frames', { count }, 'count')}
            />
            {!isReading && samples.length < selection.count && (
              <span className="secondary number">{samples.length} found</span>
            )}
          </>
        )}
        <OrderMenu samples={samples} />
      </div>
      <Span />
      <AddByTime />
    </Section>
  );
}

const SKIPS: readonly {
  key: 'skipDark' | 'skipFlat' | 'skipRepeats' | 'skipCredits';
  label: string;
  step: string;
  is: (trait: Trait) => boolean;
}[] = [
  { key: 'skipDark', label: 'Dark frames', step: 'Dark frames', is: ({ dark }) => dark },
  {
    ...{ key: 'skipFlat', label: 'Even tones, such as fades', step: 'Even tones' },
    is: ({ flat }) => flat,
  },
  {
    ...{ key: 'skipRepeats', label: 'Frames like the one before', step: 'Repeated frames' },
    is: ({ repeat }) => repeat,
  },
  { key: 'skipCredits', label: 'End credits', step: 'End credits', is: ({ credits }) => credits },
];

/** Kinds of frames that a poster can do without, and how many of them the film has. */
function LeaveOut({ samples }: { samples: readonly Frame[] }) {
  const film = useFilm();
  const { selection } = useDoc();
  if (selection.mode === 'manual') return null;
  const used = new Set(samples.map(({ time }) => time));
  const { excluded } = selection;
  return (
    <Section title="Leave out">
      {SKIPS.map(({ key, label, step, is }) => {
        const found = film.frames.filter((_, i) => {
          const trait = film.traits[i];
          return trait !== undefined && is(trait);
        });
        const shown = found.filter(({ time }) => used.has(time)).length;
        // What a frame is can only be told once all of them are there.
        const all = film.expected === null ? `${found.length} of ${film.frames.length}` : undefined;
        return (
          <Toggle
            key={key}
            label={label}
            note={shown > 0 ? `${all}, ${shown} on the poster` : all}
            value={selection[key]}
            onChange={(on) => editSelection(step, { [key]: on })}
          />
        );
      })}
      {excluded.length > 0 && (
        <Button
          className="button"
          onClick={(event) => {
            focusBeside(event.currentTarget);
            editSelection('Bring frames back', { excluded: [] });
          }}
        >
          Bring back {excluded.length} left out by hand
        </Button>
      )}
    </Section>
  );
}

/** From the video to the frames that the poster is made of. */
export function FilmPanel() {
  const samples = useSamples();
  return (
    <>
      <Begin isAbove={false} />
      <OpenFilm />
      <ChooseFrames samples={samples} />
      <LeaveOut samples={samples} />
    </>
  );
}
