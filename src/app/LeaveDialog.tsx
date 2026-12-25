import { Button } from '@base-ui/react/button';
import { filmOf, type StudioState } from '../state/studio.ts';
import { useStudio } from './context.ts';
import { Modal } from './Modal.tsx';
import { saveProjectFile } from './Toolbar.tsx';
import { dialog, leaving } from './ui.ts';

/** What going on would cost. This can change while the dialog is open. */
type Danger = 'film' | 'reading' | 'unkept' | 'saving' | 'none';
function dangerOf(state: StudioState): Danger {
  const { status } = state.project;
  if (filmOf(state).expected !== null && status !== 'new') return 'film';
  if (status === 'failed') return 'unkept';
  if (state.job) return 'reading';
  return status === 'unsaved' ? 'saving' : 'none';
}
const WORDS: Record<Danger, readonly [title: string, text: string]> = {
  film: [
    'Your poster is not saved',
    'Its film is still being read. If you go on now, the reading stops and the poster is lost.',
  ],
  reading: [
    'A film is still being read',
    'If you go on now, the reading stops. Nothing else is lost.',
  ],
  unkept: [
    'Your poster is not saved',
    'This browser could not keep it. If you go on without saving it as a file, it is lost.',
  ],
  saving: ['Your poster is being saved', 'This takes a moment.'],
  none: ['Nothing is lost', 'Your poster is safe. You can go on.'],
};

/** Asks before something is given up that the browser has not kept. */
export function LeaveDialog() {
  const danger = useStudio(dangerOf);
  const [title, text] = WORDS[danger];
  return (
    <Modal title={title} className="leave">
      <p role="status">{text}</p>
      <div className="row">
        {danger === 'unkept' && (
          <Button className="button primary" onClick={saveProjectFile}>
            Save as file
          </Button>
        )}
        <Button className="button" onClick={() => dialog.set(null)}>
          Keep working on it
        </Button>
        <Button
          className={danger === 'none' ? 'button primary' : 'button danger'}
          onClick={() => {
            const wanted = leaving.get();
            leaving.set(null);
            dialog.set(null);
            void wanted?.go();
          }}
        >
          {danger === 'none' ? 'Go on' : 'Go on without it'}
        </Button>
      </div>
    </Modal>
  );
}
