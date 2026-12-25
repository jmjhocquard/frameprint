import { Button } from '@base-ui/react/button';
import { useEffect, useRef, useState } from 'react';
import { setIn } from '../doc/edit.ts';
import { DPI } from '../doc/format.ts';
import { PALETTE_FILES, type PaletteFile, paletteFile } from '../export/palette.ts';
import type { Scene } from '../poster/scene.ts';
import {
  DEFAULT_EXPORT,
  download,
  type ExportSettings,
  exportProblem,
  exportSize,
  type FileKind,
  fileName,
  makePoster,
  posterName,
  stillsFor,
  withStills,
} from '../state/exports.ts';
import { canRead } from '../state/studio.ts';
import { Icon } from '../ui/Icon.tsx';
import { fonts, studio, useDoc, useFilm, usePoster, useStudio } from './context.ts';
import { NumberInput, Range, Section, Segments, Toggle } from './fields.tsx';
import { Modal } from './Modal.tsx';
import { atom, useAtom } from './ui.ts';

const KINDS: readonly { value: FileKind; label: string }[] = [
  { value: 'png', label: 'PNG' },
  { value: 'pdf', label: 'PDF' },
  { value: 'svg', label: 'SVG' },
  { value: 'jpeg', label: 'JPEG' },
  { value: 'webp', label: 'WebP' },
];
const NOTES: Record<FileKind, string> = {
  png: 'Every pixel as it is. For print shops that take pictures, and for screens.',
  pdf: 'Shapes and letters stay sharp at any size. Colors are RGB, not made for certified prepress.',
  svg: 'For Illustrator, Inkscape or Figma. Letters are outlines, so no fonts are needed.',
  jpeg: 'A small file for sharing. Fine lines lose a little.',
  webp: 'Smaller than JPEG at the same quality, for the web.',
};

/** The choices of the last export, for the next one. */
const settings = atom<ExportSettings>(DEFAULT_EXPORT);

type Work =
  | { step: 'idle' }
  | { step: 'pictures'; done: number; total: number }
  | { step: 'writing'; done: number }
  | { step: 'done'; name: string; size: number }
  | { step: 'failed' };

const sizeText = (bytes: number) =>
  bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} kB` : `${(bytes / 1e6).toFixed(1)} MB`;

export default function ExportDialog() {
  const doc = useDoc();
  const film = useFilm();
  const poster = usePoster();
  const chosen = useAtom(settings);
  const isReadable = useStudio(canRead);
  const isBusy = useStudio((state) => state.job !== null);
  const [work, setWork] = useState<Work>({ step: 'idle' });
  const running = useRef<AbortController | null>(null);
  const { kind, isTransparent, withBleed, withMarks, quality } = chosen;
  const { format } = doc;

  // Closing the dialog ends what it had begun.
  useEffect(() => () => running.current?.abort(), []);

  const change = (next: Partial<ExportSettings>) => {
    settings.set({ ...chosen, ...next });
    setWork({ step: 'idle' });
  };
  if (!poster) return null;
  const { scene } = poster;
  const isRaster = kind === 'png' || kind === 'jpeg' || kind === 'webp';
  const { width, height, scale } = exportSize(format, scene, withBleed);
  const longest = Math.max(film.width, film.height);
  const wanted = stillsFor(scene, scale, longest);
  const problem = exportProblem(format, scene, chosen);
  const isWorking = work.step === 'pictures' || work.step === 'writing';

  const make = async () => {
    const controller = new AbortController();
    const { signal } = controller;
    running.current = controller;
    try {
      await fonts.prepare(doc);
      let picture: Scene = scene;
      if (wanted.length > 0 && isReadable) {
        setWork({ step: 'pictures', done: 0, total: wanted.length });
        const stills = await studio.stills(wanted, signal, (done) =>
          setWork({ step: 'pictures', done, total: wanted.length }),
        );
        signal.throwIfAborted();
        picture = withStills(scene, stills);
      }
      setWork({ step: 'writing', done: 0 });
      const blob = await makePoster(picture, doc, chosen, signal, (done) =>
        setWork({ step: 'writing', done }),
      );
      signal.throwIfAborted();
      const name = posterName(doc, kind);
      download(blob, name);
      setWork({ step: 'done', name, size: blob.size });
      studio.announce(`Saved ${name}`);
    } catch {
      setWork({ step: signal.aborted ? 'idle' : 'failed' });
    } finally {
      if (running.current === controller) running.current = null;
    }
  };

  const savePalette = (file: PaletteFile) => {
    const { extension } = PALETTE_FILES[file];
    const title = doc.fields.title || 'Frameprint';
    download(paletteFile(file, scene.palette, title), fileName(`${title} palette`, extension));
    studio.announce('Saved the palette');
  };

  return (
    <Modal title="Export" className="export" isBusy={isWorking}>
      <Segments
        isBare
        label="Kind of file"
        value={kind}
        options={KINDS}
        disabled={isWorking}
        onChange={(next) => change({ kind: next })}
      />
      <p className="secondary">{NOTES[kind]}</p>
      <dl className="facts number">
        <div>
          <dt>Size</dt>
          <dd>
            {isRaster || format.unit === 'px'
              ? `${width} × ${height} px`
              : `${format.width} × ${format.height} ${format.unit}`}
          </dd>
        </div>
      </dl>
      {isRaster && format.unit !== 'px' && (
        <NumberInput
          label="Resolution"
          unit="dpi"
          value={format.dpi}
          {...{ min: DPI.min, max: DPI.max, step: 10 }}
          disabled={isWorking}
          onChange={(dpi) => studio.edit('Resolution', setIn('format', { dpi }), 'dpi')}
        />
      )}
      {(kind === 'jpeg' || kind === 'webp') && (
        <Range
          label="Quality"
          value={quality}
          {...{ min: 0.4, max: 1, step: 0.01, usual: DEFAULT_EXPORT.quality, unit: '%' }}
          disabled={isWorking}
          onChange={(next) => change({ quality: next })}
        />
      )}
      {kind !== 'jpeg' && (
        <Toggle
          label="Without paper"
          note="The background stays transparent"
          value={isTransparent}
          disabled={isWorking}
          onChange={(on) => change({ isTransparent: on })}
        />
      )}
      <Toggle
        label="With bleed"
        note={
          format.bleed > 0
            ? `${format.bleed} mm on every side, to be cut off`
            : 'Set a bleed in the format first'
        }
        value={withBleed && format.bleed > 0}
        disabled={isWorking || format.bleed === 0}
        onChange={(on) => change({ withBleed: on, ...(!on && { withMarks: false }) })}
      />
      {kind === 'pdf' && (
        <Toggle
          label="With crop marks"
          value={withMarks}
          disabled={isWorking}
          onChange={(on) => change({ withMarks: on })}
        />
      )}
      {wanted.length > 0 && !isReadable && (
        <p className="secondary">
          <Icon name="WarningCircle" size={14} /> Pictures will look soft at this size, because the
          video is not connected. Choose it again under Format to export them sharp.
        </p>
      )}
      {poster.isEmpty && (
        <p className="secondary">
          No frames are selected at the moment, so this is the poster from before.
        </p>
      )}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {work.step === 'failed' && (
        <p className="problem" role="alert">
          The file could not be made. Close other tabs or lower the resolution, then try again.
        </p>
      )}
      <div className="export-actions">
        {isWorking ? (
          <>
            <progress
              aria-label="Export"
              max={work.step === 'pictures' ? work.total : 1}
              value={work.done}
            />
            <span className="secondary number" role="status">
              {work.step === 'pictures'
                ? `Reading sharp pictures, ${work.done} of ${work.total}`
                : `Writing, ${Math.round(work.done * 100)}%`}
            </span>
            <Button className="button" onClick={() => running.current?.abort()}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            <span className="secondary" role="status">
              {work.step === 'done' && `Saved ${work.name}, ${sizeText(work.size)}`}
            </span>
            <Button
              className="button primary"
              disabled={problem !== null || isBusy}
              onClick={() => void make()}
            >
              Save {KINDS.find(({ value }) => value === kind)?.label}
            </Button>
          </>
        )}
      </div>
      <Section title="Palette only">
        <div className="palette-files">
          {(Object.keys(PALETTE_FILES) as PaletteFile[]).map((file) => (
            <Button key={file} className="button" onClick={() => savePalette(file)}>
              {PALETTE_FILES[file].label}
              <span className="secondary">{PALETTE_FILES[file].note}</span>
            </Button>
          ))}
        </div>
      </Section>
    </Modal>
  );
}
