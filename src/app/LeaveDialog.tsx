import { Button } from '@base-ui/react/button';
import { filmOf } from '../state/studio.ts';
import { useStudio } from './context.ts';
import { Modal } from './Modal.tsx';
import { saveProjectFile } from './Toolbar.tsx';
import { dialog, leaving } from './ui.ts';

/** Asks before a poster is given up that the browser has not kept. */
export function LeaveDialog() {
  const isReading = useStudio((state) => filmOf(state).expected !== null);
  return (
    <Modal title="Your poster is not saved" className="leave">
      <p>
        {isReading
          ? 'Its film is still being read. If you go on now, the reading stops and the poster is lost.'
          : 'This browser could not keep it. If you go on without saving it as a file, it is lost.'}
      </p>
      <div className="row">
        {!isReading && (
          <Button className="button primary" onClick={saveProjectFile}>
            Save as file
          </Button>
        )}
        <Button className="button" onClick={() => dialog.set(null)}>
          Keep working on it
        </Button>
        <Button
          className="button danger"
          onClick={() => {
            const wanted = leaving.get();
            leaving.set(null);
            dialog.set(null);
            void wanted?.go();
          }}
        >
          Go on without it
        </Button>
      </div>
    </Modal>
  );
}
