import { Tooltip } from '@base-ui/react/tooltip';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { composePoster, paperHex, posterSize, usesMethod } from './core/compose.ts';
import { createMeasure, download, loadPosterFonts, sceneToPng } from './core/export.ts';
import { formatTime } from './core/sampling.ts';
import type { Measure } from './core/scene.ts';
import { exportName, sceneToSvg } from './core/svg.ts';
import { type Film, useFilm } from './state/useFilm.ts';
import { useHistory } from './state/useHistory.ts';
import { Film as FilmStrip } from './ui/Film.tsx';
import { IconButton } from './ui/IconButton.tsx';
import { Inspector, type Panel } from './ui/Inspector.tsx';
import { DEFAULT_LOOK, type Look, layoutOf } from './ui/looks.ts';
import { Poster } from './ui/Poster.tsx';
import { roomLight } from './ui/room.ts';
import { Steps } from './ui/Steps.tsx';
import { type Format, Toolbar } from './ui/Toolbar.tsx';
import { COMPACT, useMedia } from './ui/useMedia.ts';

/** Layouts that mix whole films repaint this many times during sampling, not on every frame. */
const REPAINTS = 8;

/** Controls that use the arrow, Home or End keys themselves. */
const OWNS_KEYS =
  'input:not([aria-label="Marked frame"]), [role=radio], [role=tab], [role=slider], [role=menu], [role=menuitem], [role=dialog]';

/** Where letters and Escape already mean something. */
const OWNS_LETTERS = 'input:not([type=range]):not([type=radio]), [role=menu], [role=dialog]';

type Snapshot = { film: Film; title: string } & Look;

/** Typing a title or dragging in the color picker undoes as one step. */
const CONTINUOUS = ['title', 'background'] as const;

const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

export function App() {
  const state = useFilm();
  const { film, job, notice, title } = state;
  const [look, setLook] = useState<Look>(DEFAULT_LOOK);
  const [position, setPosition] = useState(0.5);
  /** Where the pointer hovers. Leaving the poster goes back to the picked sample. */
  const [preview, setPreview] = useState<number | null>(null);
  const [isMarking, setIsMarking] = useState(false);
  const [panel, setPanel] = useState<Panel>('layout');
  /** Everything but the poster is out of the way. */
  const [solo, setSolo] = useState(false);
  const compact = useMedia(COMPACT);
  const [isDragging, setIsDragging] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<{
    tone: 'error' | 'info';
    text: string;
  } | null>(null);
  const [measure, setMeasure] = useState<Measure | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const strip = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let mounted = true;
    void loadPosterFonts().then(() => mounted && setMeasure(() => createMeasure()));
    return () => {
      mounted = false;
    };
  }, []);

  // Until a new file has opened, the previous poster stays on the stage.
  const isSampling = job !== null && job.duration !== null;
  const frames = isSampling ? job.frames : film.frames;
  const total = isSampling ? job.total : film.frames.length;
  const duration = isSampling ? (job.duration as number) : film.duration;
  const isDemo = isSampling ? false : film.file === null;
  const picked = Math.min(total - 1, Math.floor(position * total));
  const shown = preview !== null && preview < total ? preview : picked;

  // Their colors shift with every frame that is added, which would flicker.
  const settled = usesMethod(look.layout) || look.layout === 'horizon' || !isSampling;
  const drawn = settled
    ? frames.length
    : frames.length - (frames.length % Math.ceil(total / REPAINTS));
  const scene = useMemo(() => {
    if (!measure) return null;
    const samples = Array.from({ length: total }, (_, i) => (i < drawn && frames[i]) || null);
    const background = paperHex(look.background, film.frames);
    const input = { ...look, background, samples, duration, title, synthetic: isDemo };
    return composePoster(input, measure);
  }, [measure, frames, drawn, total, duration, isDemo, title, look, film]);

  // A job disables the sample slider and removes Cancel when it ends. If that took keyboard
  // focus away, give it back to where the job was started, or to the strip.
  const isBusy = job !== null;
  const focusTarget = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (isBusy) return;
    const target = focusTarget.current;
    focusTarget.current = null;
    if (target && document.activeElement === document.body) target.focus({ preventScroll: true });
  }, [isBusy]);
  const rememberFocus = () => {
    const { activeElement } = document;
    if (activeElement instanceof HTMLElement && activeElement !== document.body) {
      focusTarget.current = activeElement;
    }
  };

  const pick = (index: number) => {
    if (isBusy) return;
    setPosition((Math.max(0, Math.min(total - 1, index)) + 0.5) / total);
    setPreview(null);
    setIsMarking(true);
  };

  const { restore } = state;
  const restoreSnapshot = useCallback(
    ({ film, title, ...look }: Snapshot) => {
      restore(film, title);
      setLook(look);
      setExportStatus(null);
    },
    [restore],
  );
  const snapshot: Snapshot = { film, title, ...look };
  const history = useHistory(snapshot, isBusy, CONTINUOUS, restoreSnapshot);

  const onKey = (event: KeyboardEvent) => {
    const target = event.target as Element;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y')) {
      // A text field keeps the browser's own undo.
      if (target.matches('input:not([type=range])')) return;
      event.preventDefault();
      if (key === 'y' || event.shiftKey) history.redo();
      else history.undo();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.defaultPrevented || target.closest(OWNS_LETTERS)) return;
    if (key === 'f' || (key === 'escape' && solo)) {
      event.preventDefault();
      setSolo((current) => key === 'f' && !current);
      return;
    }
    if (target.closest(OWNS_KEYS)) return;
    const [back, on] = [picked - 1, picked + 1];
    const moves: Record<string, number> = {
      ...{ arrowleft: back, arrowup: back, arrowright: on, arrowdown: on },
      ...{ home: 0, end: total - 1, pageup: picked - 10, pagedown: picked + 10 },
    };
    const next = moves[key];
    if (next === undefined) return;
    event.preventDefault();
    pick(next);
  };
  const latestOnKey = useRef(onKey);
  useEffect(() => {
    latestOnKey.current = onKey;
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => latestOnKey.current(event);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);

  // A finished export needs no action, so its message leaves by itself.
  useEffect(() => {
    if (exportStatus?.tone !== 'info') return;
    const timer = setTimeout(() => setExportStatus(null), 6000);
    return () => clearTimeout(timer);
  }, [exportStatus]);

  const changeLook = (change: Partial<Look>) => {
    setLook((current) => ({ ...current, ...change }));
    setExportStatus(null);
  };

  const importFile = (file: File | undefined) => {
    if (!file) return;
    setExportStatus(null);
    setIsMarking(false);
    setPreview(null);
    setSolo(false);
    rememberFocus();
    void state.importFile(file);
  };

  const exportPoster = async (format: Format) => {
    if (!scene) return;
    setIsExporting(true);
    setExportStatus(null);
    try {
      const blob =
        format === 'svg'
          ? new Blob([sceneToSvg(scene, title, await loadPosterFonts())], {
              type: 'image/svg+xml',
            })
          : await sceneToPng(scene, format === 'png-large' ? 2 : 1);
      const name = exportName(title, look.ratio, format === 'svg' ? 'svg' : 'png');
      download(blob, name);
      setExportStatus({ tone: 'info', text: `Exported ${name}` });
    } catch {
      const text = {
        png: "The PNG couldn't be created. Try SVG.",
        'png-large': "This browser can't make a PNG that large. Try the smaller PNG, or SVG.",
        svg: "The SVG couldn't be created. Try PNG.",
      }[format];
      setExportStatus({ tone: 'error', text });
    } finally {
      setIsExporting(false);
    }
  };

  const size = posterSize(look.ratio);
  const message = notice ?? exportStatus;
  const steps = {
    ...{ index: shown, total, duration, job, onPick: pick, onCancel: state.cancel },
    time: frames[shown]?.time,
    onCancelFocus: () => {
      focusTarget.current = strip.current;
    },
  };

  return (
    // The whole page accepts drops: a miss would make the browser open the file itself.
    // biome-ignore lint/a11y/noStaticElementInteractions: Import video is the keyboard equivalent.
    <div
      className="workspace"
      data-solo={(solo && !compact) || undefined}
      // Steady during an import: following every new sample would keep changing the room.
      style={roomLight(film.frames[Math.min(film.frames.length - 1, picked)])}
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsDragging(false);
        }
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setIsDragging(false);
        importFile(event.dataTransfer.files[0]);
      }}
    >
      <p className="visually-hidden" role="status">
        {state.summary}
      </p>
      <input
        ref={fileInput}
        type="file"
        accept="video/*,.mp4,.webm"
        hidden
        data-testid="file-input"
        onChange={(event) => {
          importFile(event.currentTarget.files?.[0]);
          // Clearing the value lets the same file be chosen twice in a row.
          event.currentTarget.value = '';
        }}
      />
      <Tooltip.Provider delay={500}>
        <Toolbar
          compact={compact}
          fileName={job?.file.name ?? film.file?.name ?? null}
          length={formatTime(duration)}
          dimensions={(scale) => `${size.width * scale} × ${size.height * scale} px`}
          solo={solo}
          canUndo={history.canUndo}
          canRedo={history.canRedo}
          canExport={scene !== null && !isBusy && !isExporting}
          onUndo={history.undo}
          onRedo={history.redo}
          onResetSettings={() => changeLook(DEFAULT_LOOK)}
          onCloseVideo={() => {
            state.closeVideo();
            setIsMarking(false);
            setExportStatus(null);
          }}
          onImport={() => fileInput.current?.click()}
          onSolo={() => setSolo(!solo)}
          onExport={exportPoster}
        />

        <main className="stage">
          <div className="easel">
            {scene && (
              <Poster
                scene={scene}
                label={`${layoutOf(look.layout).label} poster of ${total} samples over ${formatTime(duration)}${title ? `, titled ${title}` : ''}${isDemo ? '. Synthetic demo' : ''}`}
                marked={!isBusy && (isMarking || preview !== null) ? shown : null}
                onPreview={(index) => setPreview(isBusy ? null : index)}
                onPick={pick}
                onEditTitle={() => {
                  flushSync(() => setPanel('finish'));
                  titleInput.current?.focus();
                  titleInput.current?.select();
                }}
              />
            )}
          </div>
          {message && (
            <div className="message" data-tone={message.tone}>
              <p role={message.tone === 'error' ? 'alert' : 'status'}>{message.text}</p>
              <IconButton
                label="Dismiss"
                onClick={() => {
                  state.dismiss();
                  setExportStatus(null);
                  strip.current?.focus({ preventScroll: true });
                }}
              >
                <XIcon size={16} />
              </IconButton>
            </div>
          )}
          {isDragging && (
            <div className="drop">
              <p>Drop a video to sample it. It stays on this device.</p>
            </div>
          )}
        </main>

        <section className="transport" aria-label="Frames">
          {compact && <Steps {...steps} />}
          <FilmStrip
            vertical={!compact}
            frames={frames}
            total={total}
            method={look.method}
            index={shown}
            disabled={isBusy}
            inputRef={strip}
            onPick={pick}
            onPreview={(index) => setPreview(isBusy ? null : index)}
          />
        </section>

        <Inspector
          compact={compact}
          frame={frames[Math.min(shown, frames.length - 1)]}
          film={film}
          look={look}
          title={title}
          busy={isBusy}
          sampleCount={job?.total ?? film.frames.length}
          panel={panel}
          titleRef={titleInput}
          steps={steps}
          onPanel={setPanel}
          onTitle={(next) => {
            state.setTitle(next);
            setExportStatus(null);
          }}
          onLook={changeLook}
          onSampleCount={(count) => {
            setExportStatus(null);
            rememberFocus();
            state.setCount(count);
          }}
          onKeepBars={(keep) => {
            setExportStatus(null);
            rememberFocus();
            state.setKeepBars(keep);
          }}
        />
      </Tooltip.Provider>
    </div>
  );
}
