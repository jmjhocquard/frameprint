import { Button } from '@base-ui/react/button';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isDemo } from '../state/film.ts';
import { filmOf, type Job } from '../state/studio.ts';
import { Icon } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { fonts, studio, useDoc, useFonts, useStudio } from './context.ts';
import { focusStage, openPanel, useAtom } from './ui.ts';

/** News that need no answer leave by themselves, errors stay until they are closed. */
const STAY = 9000;

/** What is being read, and the way to stop it. The film carries it where it has its own place. */
export function JobBar() {
  const job = useStudio((state) => state.job);
  return job && <RunningJob job={job} />;
}

function RunningJob({ job }: { job: Job }) {
  const place = useRef<HTMLDivElement>(null);
  // It goes when the job ends, and must not take the focus along with its button.
  useLayoutEffect(
    () => () => {
      if (place.current?.contains(document.activeElement)) focusStage();
    },
    [],
  );
  const { name, done, total, kind } = job;
  const isOpen = total !== null;
  return (
    <div ref={place} className="message job">
      <span className="message-text">
        <span className="job-name">{isOpen ? `Reading ${name}` : `Opening ${name}`}</span>
        {isOpen && (
          <span className="number secondary">
            {' '}
            {done} of {total}
          </span>
        )}
      </span>
      <progress
        aria-label={kind === 'import' ? 'Importing the film' : 'Reading more moments'}
        max={total ?? 1}
        {...(isOpen && { value: done })}
      />
      <Button
        className="button"
        onClick={() => {
          focusStage();
          studio.cancel();
        }}
      >
        Cancel
      </Button>
    </div>
  );
}

function NoticeBar() {
  const notice = useStudio((state) => state.notice);
  const place = useRef<HTMLDivElement>(null);
  // Nobody has to hurry while they read it with the pointer or the keyboard on it.
  const [isHeld, setHeld] = useState(false);
  const close = () => {
    focusStage();
    setHeld(false);
    studio.dismiss();
  };
  useEffect(() => {
    if (isHeld || !notice || notice.tone === 'error' || notice.action) return;
    const timer = setTimeout(studio.dismiss, STAY);
    return () => clearTimeout(timer);
  }, [notice, isHeld]);
  return (
    // Always in the page, because a region that arrives with its text is not read out everywhere.
    <div className="notice-place" role={notice?.tone === 'error' ? 'alert' : 'status'}>
      {notice && (
        // biome-ignore lint/a11y/noStaticElementInteractions: this only waits while it is in use
        <div
          className="message"
          data-tone={notice.tone}
          key={notice.id}
          ref={place}
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(place.current?.contains(document.activeElement) ?? false)}
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
        >
          {notice.tone === 'error' && <Icon name="WarningCircle" size={16} />}
          <span className="message-text">{notice.text}</span>
          {notice.action && (
            <Button
              className="button"
              onClick={() => {
                const { run } = notice.action as NonNullable<typeof notice.action>;
                close();
                run();
              }}
            >
              {notice.action.label}
            </Button>
          )}
          <IconButton label="Dismiss" side="top" onClick={close}>
            <Icon name="X" size={16} />
          </IconButton>
        </div>
      )}
    </div>
  );
}

/** Fonts that did not arrive. The poster shows stand-ins for them until they do. */
function FontBar() {
  const { failed, book } = useFonts();
  const doc = useDoc();
  const [closed, setClosed] = useState<ReadonlySet<string> | null>(null);
  // Without a book not even the first font is there, whichever that was.
  const missing = book ? fonts.failuresOf(doc) : failed.size;
  if (missing === 0 || closed === failed) return null;
  const count = missing === 1 ? 'A font' : `${missing} fonts`;
  return (
    <div className="message" data-tone="error" role="alert">
      <Icon name="WarningCircle" size={16} />
      <span className="message-text">
        {book
          ? `${count} could not be loaded, so another one stands in. Check your connection.`
          : 'The type could not be loaded, and without it no poster can be drawn. Check your connection.'}
      </span>
      <Button
        className="button"
        onClick={() => {
          focusStage();
          void fonts.retry(doc);
        }}
      >
        Try again
      </Button>
      {book && (
        <IconButton
          label="Dismiss"
          side="top"
          onClick={() => {
            focusStage();
            setClosed(failed);
          }}
        >
          <Icon name="X" size={16} />
        </IconButton>
      )}
    </div>
  );
}

/** Words for the first visit: what this is, and where to begin. They go with the first film. */
export function DemoNote() {
  const isShown = useStudio(
    (state) => isDemo(filmOf(state)) && state.project.status === 'new' && !state.job,
  );
  if (!isShown) return null;
  return (
    <p className="demo-note">
      <span>
        <span className="demo-extra">A demo film. </span>Import yours: it never leaves this browser.
      </span>
    </p>
  );
}

/**
 * `film` is where the film stands, which says itself how far it has been read. In a panel it can be
 * scrolled away when more frames are asked for below it, so there it only does so for an import.
 */
export function Notices({ film }: { film: 'dock' | 'panel' | null }) {
  const isFilmOpen = useAtom(openPanel) === 'film';
  const isImport = useStudio((state) => state.job?.kind === 'import');
  const hasFilm = film === 'dock' || (film === 'panel' && isFilmOpen && isImport);
  return (
    <div className="notices">
      <FontBar />
      <NoticeBar />
      {!hasFilm && <JobBar />}
    </div>
  );
}
