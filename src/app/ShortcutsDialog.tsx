import { writeSetting } from '../state/storage.ts';
import { Toggle } from './fields.tsx';
import { Modal } from './Modal.tsx';
import { SHORTCUTS } from './shortcuts.ts';
import { singleKeys, useAtom } from './ui.ts';

export default function ShortcutsDialog() {
  const hasSingle = useAtom(singleKeys);
  return (
    <Modal title="Keyboard shortcuts" className="shortcuts">
      {SHORTCUTS.map(({ title, keys }) => (
        <section key={title}>
          <h3>{title}</h3>
          <dl>
            {keys.map(([key, does, isSingle]) => (
              <div key={key} data-off={(isSingle && !hasSingle) || undefined}>
                <dt>
                  <kbd>{key}</kbd>
                </dt>
                <dd>{does}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <Toggle
        label="Shortcuts of a single key"
        note="Turn these off if you speak to your computer or press keys by accident"
        value={hasSingle}
        onChange={(on) => {
          singleKeys.set(on);
          void writeSetting('single-keys', on);
        }}
      />
    </Modal>
  );
}
