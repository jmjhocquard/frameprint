import { Segments } from '../fields.tsx';
import { textPart, useAtom } from '../ui.ts';
import { TypePanel } from './Type.tsx';
import { WordsPanel } from './Words.tsx';

/** What the poster says, and what its letters look like. */
export function TextPanel() {
  const part = useAtom(textPart);
  return (
    <>
      <Segments
        isBare
        label="Text"
        value={part}
        options={[
          { value: 'words', label: 'Words' },
          { value: 'type', label: 'Type' },
        ]}
        onChange={textPart.set}
      />
      {part === 'words' ? <WordsPanel /> : <TypePanel />}
    </>
  );
}
