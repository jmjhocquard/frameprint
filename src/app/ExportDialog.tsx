import { Button } from '@base-ui/react/button';
import { useEffect, useRef, useState } from 'react';
import { setIn } from '../doc/edit.ts';
import { DPI, formatProblem } from '../doc/format.ts';
import { PALETTE_FILES, type PaletteFile, paletteFile } from '../export/palette.ts';
import { ExportError } from '../export/raster.ts';
import type { Scene } from '../poster/scene.ts';
import {
  EXPORT_PRESETS,
  type ExportPreset,
  matching,
  readExportPresets,
  sheetFor,
} from '../state/exportPresets.ts';
import {
  DEFAULT_EXPORT,
  download,
  type ExportSettings,
  exportProblem,
  exportSize,
  type FileKind,
  fileName,
  hasLiveText,
  makePoster,
  posterName,
  stillsFor,
  withStills,
} from '../state/exports.ts';
import { canRead, docOf } from '../state/studio.ts';
import { Icon } from '../ui/Icon.tsx';
import {
  fonts,
  poster as posterView,
  studio,
  useDoc,
  useFilm,
  usePoster,
  useStudio,
} from './context.ts';
import { openFilmOf } from './demos.ts';
import { NumberInput, Picker, Range, Section, Segments, TextInput, Toggle } from './fields.tsx';
import { chooseFile, openFile, VIDEO_TYPES } from './files.ts';
import { kept } from './kept.ts';
import { Modal } from './Modal.tsx';
import { VideoLink } from './TryFilms.tsx';
import { drawThumb, thumbSize } from './thumbs.ts';
import { atom, useAtom, useStepFocus } from './ui.ts';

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

/** No bundled font has every letter there is. */
const LIVE_TEXT =
  'For Illustrator, Inkscape or Figma. Some letters come from the fonts of this device, so they can look different on another. PDF and PNG keep them as they are.';

/** The choices of the last export, for the next one. */
const settings = atom<ExportSettings>(DEFAULT_EXPORT);

type Work =
  | { step: 'idle' }
  | { step: 'pictures'; done: number; total: number }
  | { step: 'writing'; done: number }
  /** Soft if the video could not give its sharp pictures. */
  | { step: 'done'; name: string; size: number; isSoft: boolean }
  /** `why` if the reason is known, in words for the user. */
  | { step: 'failed'; why: string | null };

const sizeText = (bytes: number) =>
  bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} kB` : `${(bytes / 1e6).toFixed(1)} MB`;

const previewSide = () => 384 * Math.min(2, devicePixelRatio);

/** The file as it will be, painted by the same code that writes the pictures. */
function Preview(props: { scene: Scene; isTransparent: boolean; withBleed: boolean }) {
  const { scene, isTransparent, withBleed } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const hasDrawn = useRef(false);
  const { width, height, bleed } = scene;
  // Without a size, the choices below it would move when it is drawn, away from a click. Only the
  // first one: a canvas that is given another size loses its picture before the next is ready.
  const [size] = useState(() => thumbSize(scene, previewSide(), withBleed ? bleed : 0));
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const controller = new AbortController();
    const { signal } = controller;
    const draw = () =>
      void drawThumb(element, scene, previewSide(), {
        ...{ bleed: withBleed ? bleed : 0, isTransparent, isLarge: true, signal },
      });
    // Not while the dialog comes in, which the work would hold up.
    const timer = setTimeout(draw, hasDrawn.current ? 0 : 160);
    hasDrawn.current = true;
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [scene, bleed, isTransparent, withBleed]);
  const [across, down] = [width, height].map((side) => `${(bleed / (side + bleed * 2)) * 100}%`);
  return (
    <figure className="export-preview">
      <div className="export-sheet" data-transparent={isTransparent || undefined}>
        <canvas ref={canvas} {...size} role="img" aria-label="How the file will look" />
        {withBleed && (
          <span
            className="export-cut"
            style={{ left: across, right: across, top: down, bottom: down }}
          />
        )}
      </div>
      {withBleed && (
        <figcaption className="secondary">The dashed line is where it is cut</figcaption>
      )}
    </figure>
  );
}

/** The user's own ways of exporting, kept in this browser. */
const ownPresets = kept<readonly ExportPreset[]>('export-presets', [], readExportPresets);

/** Choosing, keeping and deleting ways of exporting. */
function Presets(props: { chosen: ExportSettings; onUse: (preset: ExportPreset) => void }) {
  const { chosen, onUse } = props;
  const { format } = useDoc();
  const own = useAtom(ownPresets.value);
  const [name, setName] = useState<string | null>(null);
  const place = useRef<HTMLElement>(null);
  useStepFocus(place, name === null ? null : 'keep');
  useEffect(() => void ownPresets.load(), []);
  const all = [...EXPORT_PRESETS, ...own];
  const current = matching(all, chosen, format);
  if (name !== null) {
    const keep = () => {
      const given = name.trim() || 'My export';
      const { dpi, unit, bleed } = format;
      const next = {
        ...{ name: given, settings: chosen, dpi: unit === 'px' ? null : dpi },
        bleed: chosen.withBleed ? bleed : 0,
      };
      // The same name again means the same preset, changed.
      void ownPresets.change((now) => [...now.filter((known) => known.name !== given), next]);
      setName(null);
    };
    return (
      <form
        className="preset-row"
        ref={(element) => {
          place.current = element;
        }}
        onSubmit={(event) => {
          event.preventDefault();
          keep();
        }}
      >
        <TextInput label="Name of the preset" value={name} maxLength={100} onChange={setName} />
        <Button className="button" type="submit">
          Keep
        </Button>
        <Button className="button quiet" onClick={() => setName(null)}>
          Cancel
        </Button>
      </form>
    );
  }
  return (
    <div
      className="preset-row"
      ref={(element) => {
        place.current = element;
      }}
    >
      <Picker
        label="Preset"
        value={current ? String(all.indexOf(current)) : ''}
        options={[
          ...(current ? [] : [{ value: '', label: 'Settings of your own' }]),
          ...all.map(({ name: label }, i) => ({ value: String(i), label })),
        ]}
        onChange={(place) => {
          const wanted = all[Number(place)];
          if (place !== '' && wanted) onUse(wanted);
        }}
      />
      {current && own.includes(current) ? (
        <Button
          className="button quiet"
          onClick={() =>
            void ownPresets.change((now) => now.filter(({ name: known }) => known !== current.name))
          }
        >
          Delete preset
        </Button>
      ) : (
        <Button
          className="button quiet"
          data-step="keep"
          disabled={current !== undefined}
          focusableWhenDisabled
          onClick={() => setName('')}
        >
          Keep as preset
        </Button>
      )}
    </div>
  );
}

export default function ExportDialog() {
  const doc = useDoc();
  const film = useFilm();
  const poster = usePoster();
  const chosen = useAtom(settings);
  const isReadable = useStudio(canRead);
  const known = openFilmOf(useFilm());
  const isBusy = useStudio((state) => state.job !== null);
  const [work, setWork] = useState<Work>({ step: 'idle' });
  const running = useRef<AbortController | null>(null);
  /** A resolution that was typed and that no sheet of this size can have. */
  const [badDpi, setBadDpi] = useState<number | null>(null);
  const { kind, isTransparent, withBleed, withMarks, quality } = chosen;
  const { format } = doc;

  // Closing the dialog ends what it had begun.
  useEffect(() => () => running.current?.abort(), []);

  const change = (next: Partial<ExportSettings>) => {
    settings.set({ ...chosen, ...next });
    // Not every kind of file has pixels.
    setBadDpi(null);
    setWork({ step: 'idle' });
  };
  if (!poster) return null;
  const { scene } = poster;
  const isRaster = kind === 'png' || kind === 'jpeg' || kind === 'webp';
  const { width, height, scale } = exportSize(format, scene, withBleed);
  const longest = Math.max(film.width, film.height);
  const wanted = stillsFor(scene, scale, longest);
  const badFormat = badDpi === null ? null : formatProblem({ ...format, dpi: badDpi });
  const problem = badFormat ?? exportProblem(format, scene, chosen);
  const isWorking = work.step === 'pictures' || work.step === 'writing';

  const make = async () => {
    const controller = new AbortController();
    const { signal } = controller;
    running.current = controller;
    setWork({ step: 'writing', done: 0 });
    try {
      const now = docOf(studio.getState());
      await fonts.prepare(now);
      signal.throwIfAborted();
      // Until its fonts are there, the page shows the poster from before the last change.
      const current = posterView.get();
      if (!current || !fonts.isReady(now)) throw new Error('The fonts did not arrive.');
      let picture: Scene = current.scene;
      let isSoft = false;
      const { scale } = exportSize(now.format, picture, withBleed);
      const large = stillsFor(picture, scale, longest);
      if (large.length > 0 && isReadable) {
        const total = large.length;
        setWork({ step: 'pictures', done: 0, total });
        try {
          const stills = await studio.stills(large, signal, (done) =>
            setWork({ step: 'pictures', done, total }),
          );
          picture = withStills(picture, stills);
        } catch {
          // The video may have been moved since. The small pictures are still there.
          isSoft = true;
        }
        signal.throwIfAborted();
        setWork({ step: 'writing', done: 0 });
      }
      const blob = await makePoster(picture, now, chosen, signal, (done) =>
        setWork({ step: 'writing', done }),
      );
      signal.throwIfAborted();
      const name = posterName(now, kind);
      download(blob, name);
      setWork({ step: 'done', name, size: blob.size, isSoft });
      studio.announce(`Saved ${name}`);
    } catch (error) {
      const why = error instanceof ExportError ? error.message : null;
      setWork(signal.aborted ? { step: 'idle' } : { step: 'failed', why });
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

  const applyPreset = (preset: ExportPreset) => {
    const sheet = sheetFor(preset, format);
    if (sheet) studio.edit('Export preset', setIn('format', sheet));
    change(preset.settings);
  };

  return (
    <Modal title="Export" className="export" isBusy={isWorking}>
      <div className="export-columns">
        <Preview
          scene={scene}
          isTransparent={isTransparent && kind !== 'jpeg'}
          withBleed={withBleed && format.bleed > 0}
        />
        <div className="export-settings">
          {!isWorking && <Presets chosen={chosen} onUse={applyPreset} />}
          <Segments
            isBare
            label="Kind of file"
            value={kind}
            options={KINDS}
            disabled={isWorking}
            onChange={(next) => change({ kind: next })}
          />
          <p className="secondary">
            {kind === 'svg' && hasLiveText(scene) ? LIVE_TEXT : NOTES[kind]}
          </p>
          <dl className="facts number">
            <div>
              <dt>Size</dt>
              <dd>
                {(isRaster || format.unit === 'px') && `${width} × ${height} px`}
                {isRaster && format.unit !== 'px' && ', for a sheet of '}
                {format.unit !== 'px' && `${format.width} × ${format.height} ${format.unit}`}
              </dd>
            </div>
          </dl>
          {isRaster && format.unit !== 'px' && (
            <NumberInput
              label="Resolution"
              unit="dpi"
              value={badDpi ?? format.dpi}
              {...{ min: DPI.min, max: DPI.max, step: 10 }}
              disabled={isWorking}
              onChange={(dpi) => {
                // Stored, such a sheet could not be opened again.
                const isPossible = formatProblem({ ...format, dpi }) === null;
                setBadDpi(isPossible ? null : dpi);
                if (isPossible) studio.edit('Resolution', setIn('format', { dpi }), 'dpi');
              }}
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
                : 'Set a bleed in the Sheet panel first'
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
            <div className="row">
              <p className="secondary">
                <Icon name="WarningCircle" size={14} /> Pictures will look soft at this size,
                because the video is not connected.
                {known && (
                  <>
                    {' '}
                    <VideoLink film={known} />
                  </>
                )}
              </p>
              <Button
                className="button"
                onClick={() =>
                  void chooseFile(VIDEO_TYPES).then(
                    (file) => file && studio.reconnect(file, openFile),
                  )
                }
              >
                {known ? 'Choose the video' : 'Choose the video again'}
              </Button>
            </div>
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
              {work.why ??
                'The file could not be made. Close other tabs or lower the resolution, then try again.'}
            </p>
          )}
          {work.step === 'done' && work.isSoft && (
            <p className="problem" role="alert">
              The video could not be read again, so the file has the small pictures. If it was moved
              or changed, import it again for sharp ones.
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
        </div>
      </div>
    </Modal>
  );
}
