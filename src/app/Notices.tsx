import { Button } from '@base-ui/react/button';
import { useEffect } from 'react';
import { isDemo } from '../state/film.ts';
import { filmOf } from '../state/studio.ts';
import { Icon } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { fonts, studio, useDoc, useFonts, useStudio } from './context.ts';

/** News that need no answer leave by themselves, errors stay until they are closed. */
const STAY = 9000;

function JobBar() {
  const job = useStudio((state) => state.job);
  if (!job) return null;
  const { name, done, total, kind } = job;
  const isOpen = total !== null;
  return (
    <div className="message job">
      <span className="message-text">
        {isOpen ? `Reading ${name}` : `Opening ${name}`}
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
      <Button className="button" onClick={studio.cancel}>
        Cancel
      </Button>
    </div>
  );
}

function NoticeBar() {
  const notice = useStudio((state) => state.notice);
  useEffect(() => {
    if (!notice || notice.tone === 'error' || notice.action) return;
    const timer = setTimeout(studio.dismiss, STAY);
    return () => clearTimeout(timer);
  }, [notice]);
  return (
    // Always in the page, because a region that arrives with its text is not read out everywhere.
    <div className="notice-place" role={notice?.tone === 'error' ? 'alert' : 'status'}>
      {notice && (
        <div className="message" data-tone={notice.tone} key={notice.id}>
          {notice.tone === 'error' && <Icon name="WarningCircle" size={16} />}
          <span className="message-text">{notice.text}</span>
          {notice.action && (
            <Button
              className="button"
              onClick={() => {
                const { run } = notice.action as NonNullable<typeof notice.action>;
                studio.dismiss();
                run();
              }}
            >
              {notice.action.label}
            </Button>
          )}
          <IconButton label="Dismiss" side="top" onClick={studio.dismiss}>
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
  if (failed.size === 0) return null;
  const count = failed.size === 1 ? 'A font' : `${failed.size} fonts`;
  return (
    <div className="message" data-tone="error" role="alert">
      <Icon name="WarningCircle" size={16} />
      <span className="message-text">
        {book
          ? `${count} could not be loaded, so another one stands in. Check your connection.`
          : 'The type could not be loaded, and without it no poster can be drawn. Check your connection.'}
      </span>
      <Button className="button" onClick={() => void fonts.retry(doc)}>
        Try again
      </Button>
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

export function Notices() {
  return (
    <div className="notices">
      <FontBar />
      <NoticeBar />
      <JobBar />
    </div>
  );
}
