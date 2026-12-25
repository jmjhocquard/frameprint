import './styles/app.css';
import { Tooltip } from '@base-ui/react/tooltip';
import {
  type DragEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { composePoster, paperHex, posterSize, usesMethod } from './core/compose.ts';
import { createMeasure, download, loadPosterFonts, sceneToPng } from './core/export.ts';
import { formatTime } from './core/sampling.ts';
import type { Measure } from './core/scene.ts';
import { exportName, sceneToSvg } from './core/svg.ts';
import { type Film, useFilm } from './state/useFilm.ts';
import { useHistory } from './state/useHistory.ts';
import { describeSample, Film as FilmStrip } from './ui/Film.tsx';
import { Icon } from './ui/Icon.tsx';
import { IconButton } from './ui/IconButton.tsx';
import { Inspector, type Panel } from './ui/Inspector.tsx';
import { DEFAULT_LOOK, type Look, layoutOf } from './ui/looks.ts';
import { Poster } from './ui/Poster.tsx';
import { roomLight } from './ui/room.ts';
import { SoloBar } from './ui/SoloBar.tsx';
import { JobStatus, Steps } from './ui/Steps.tsx';
import { type Format, Toolbar } from './ui/Toolbar.tsx';
import { COMPACT, SLIM, useMedia, usePixelRatio } from './ui/useMedia.ts';

/** Layouts that mix whole films repaint this many times during sampling, not on every frame. */
const REPAINTS = 8;

/** Controls that use the arrow, Home or End keys themselves. */
const OWNS_KEYS =
  'input:not([aria-label="Marked frame"]), [role=radio], [role=tab], [role=slider], [role=menu], [role=menuitem], [role=dialog]';

/** Inputs that have no undo of their own, unlike a text field. */
const WITHOUT_UNDO = ['range', 'radio', 'checkbox', 'color', 'file'];

/** Where letters and Escape already mean something. */
const OWNS_LETTERS = 'input:not([type=range]):not([type=radio]), [role=menu], [role=dialog]';

type Snapshot = { film: Film; title: string } & Look;

/** What undo and redo say they changed. */
const FIELDS: Record<keyof Snapshot, string> = {
  film: 'video or samples',
  title: 'title',
  layout: 'layout',
  ratio: 'format',
  method: 'color reading',
  background: 'paper',
};

/** How long a message that needs no action stays. */
const MESSAGE_TIME = 6000;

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
  /** The poster alone, one of its pixels to one of the screen's, to scroll around in. */
  const [full, setFull] = useState(false);
  /** Said by screen readers after an action that moves no focus and shows no message. */
  const [announcement, setAnnouncement] = useState('');
  const compact = useMedia(COMPACT);
  const slim = useMedia(SLIM);
  const pixelRatio = usePixelRatio();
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
  const easel = useRef<HTMLDivElement>(null);
  const exitSolo = useRef<HTMLButtonElement>(null);
  const more = useRef<HTMLButtonElement>(null);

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
  const isDemo = (isSampling ? job.file : film.file) === null;
  const picked = Math.min(total - 1, Math.floor(position * total));
  const shown = preview !== null && preview < total ? preview : picked;

  // Their colors shift with every frame that is added, which would flicker. The first few
  // repaints come sooner, so that the sheet is not left blank.
  const settled = usesMethod(look.layout) || look.layout === 'horizon' || !isSampling;
  const interval = Math.ceil(total / REPAINTS);
  const drawn =
    settled || frames.length === 0
      ? frames.length
      : frames.length < interval
        ? 2 ** Math.floor(Math.log2(frames.length))
        : frames.length - (frames.length % interval);
  const paper = useMemo(() => paperHex(look.background, film.frames), [look.background, film]);
  const scene = useMemo(() => {
    if (!measure) return null;
    const samples = Array.from({ length: total }, (_, i) => (i < drawn && frames[i]) || null);
    const input = { ...look, background: paper, samples, duration, title, synthetic: isDemo };
    return composePoster(input, measure);
  }, [measure, frames, drawn, total, duration, isDemo, title, look, paper]);

  // A job disables the crop switch and removes Cancel when it ends. If that took keyboard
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

  // The same words twice would not be a change, so they would not be said again.
  const announce = (text: string) =>
    setAnnouncement((last) => (last === text ? `${text}\u00a0` : text));

  /** Moves without the strip, which would have told screen readers itself. */
  const step = (index: number) => {
    if (isBusy) return;
    const next = Math.max(0, Math.min(total - 1, index));
    pick(next);
    if (document.activeElement !== strip.current) {
      announce(describeSample(frames[next], next, total, look.method));
    }
  };

  const beforeSolo = useRef<HTMLElement | null>(null);
  const wasSolo = useRef(false);
  const changeSolo = (next: boolean) => {
    if (next) beforeSolo.current = document.activeElement as HTMLElement | null;
    setSolo(next);
    setFull(false);
  };
  useEffect(() => {
    if (solo === wasSolo.current) return;
    wasSolo.current = solo;
    if (solo) {
      exitSolo.current?.focus();
      return;
    }
    // A menu item is gone by now; the button that opened its menu stands in for it.
    for (const target of [beforeSolo.current, more.current, strip.current]) {
      if (!target?.isConnected || target === document.body) continue;
      target.focus({ preventScroll: true });
      if (document.activeElement === target) return;
    }
  }, [solo]);
  useLayoutEffect(() => {
    const view = easel.current;
    if (!full || !view) return;
    view.scrollTo(
      (view.scrollWidth - view.clientWidth) / 2,
      (view.scrollHeight - view.clientHeight) / 2,
    );
    view.focus({ preventScroll: true });
  }, [full]);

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
  const travel = (way: 'undo' | 'redo') => {
    const changed = history[way]().map((key) => FIELDS[key]);
    if (changed.length > 0) {
      announce(`${way === 'undo' ? 'Undone' : 'Redone'}: ${changed.join(', ')}`);
    }
  };

  const onKey = (event: KeyboardEvent) => {
    const target = event.target as Element;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y')) {
      // A text field keeps the browser's own undo.
      if (target instanceof HTMLInputElement && !WITHOUT_UNDO.includes(target.type)) return;
      event.preventDefault();
      travel(key === 'y' || event.shiftKey ? 'redo' : 'undo');
      return;
    }
    // With a modifier, so that dictated words or a stray key cannot trigger it.
    if ((event.ctrlKey || event.metaKey) && !event.altKey && key === '.') {
      if (target.closest('[role=menu], [role=dialog]')) return;
      event.preventDefault();
      changeSolo(!solo);
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.defaultPrevented || target.closest(OWNS_LETTERS)) return;
    // At full size the keys scroll, and in the inspector the page keys do.
    if (full || target.closest(OWNS_KEYS)) return;
    if (key.startsWith('page') && target.closest('.inspector')) return;
    // A page too tall for its window, as at 400% zoom, needs the keys to scroll.
    if (target === document.body && document.documentElement.scrollHeight > innerHeight) return;
    const [back, on] = [picked - 1, picked + 1];
    const moves: Record<string, number> = {
      ...{ arrowleft: back, arrowup: back, arrowright: on, arrowdown: on },
      ...{ home: 0, end: total - 1, pageup: picked - 10, pagedown: picked + 10 },
    };
    const next = moves[key];
    if (next === undefined) return;
    event.preventDefault();
    step(next);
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
  // Ahead of the tooltip of the button in focus, which would keep the first Escape to itself.
  useEffect(() => {
    if (!solo) return;
    const listener = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      setSolo(false);
      setFull(false);
    };
    window.addEventListener('keydown', listener, { capture: true });
    return () => window.removeEventListener('keydown', listener, { capture: true });
  }, [solo]);

  const { dismiss } = state;
  const message = notice ?? exportStatus;
  const [isMessageFocused, setIsMessageFocused] = useState(false);
  const clearMessage = useCallback(() => {
    dismiss();
    setExportStatus(null);
    // A button that is removed does not always say that it has lost the focus.
    setIsMessageFocused(false);
  }, [dismiss]);
  // Good news needs no action, so it leaves by itself, but not from under the keyboard focus.
  useEffect(() => {
    if (message?.tone !== 'info' || isMessageFocused) return;
    const timer = setTimeout(clearMessage, MESSAGE_TIME);
    return () => clearTimeout(timer);
  }, [message, isMessageFocused, clearMessage]);

  const changeLook = (change: Partial<Look>) => {
    setLook((current) => ({ ...current, ...change }));
    setExportStatus(null);
  };

  const importFile = (file: File | undefined) => {
    if (!file) return;
    setExportStatus(null);
    setIsMarking(false);
    setPreview(null);
    if (solo) changeSolo(false);
    rememberFocus();
    void state.importFile(file);
  };

  const exportPoster = async (format: Format) => {
    if (!scene) return;
    setIsExporting(true);
    clearMessage();
    try {
      const blob =
        format === 'svg'
          ? new Blob([sceneToSvg(scene, title, await loadPosterFonts())], {
              type: 'image/svg+xml',
            })
          : await sceneToPng(scene, format === 'png-large' ? 2 : 1);
      const longest = Math.max(size.width, size.height);
      const pixels = { svg: undefined, png: longest, 'png-large': longest * 2 }[format];
      const name = exportName(title, look.ratio, pixels);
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
  const steps = {
    ...{ index: shown, total, duration, busy: isBusy, onStep: step },
    time: frames[shown]?.time,
  };
  const jobStatus = job && {
    ...{ job, onCancel: state.cancel },
    onCancelFocus: () => {
      focusTarget.current = strip.current;
    },
  };
  const hovered = !isBusy && preview !== null && shown !== picked;
  const held = hovered && isMarking ? picked : null;

  return (
    // The whole page accepts drops: a miss would make the browser open the file itself.
    // biome-ignore lint/a11y/noStaticElementInteractions: Import video is the keyboard equivalent.
    <div
      className="workspace"
      data-solo={solo || undefined}
      data-full={full || undefined}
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
      <p className="visually-hidden" role="status">
        {announcement}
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
        {solo && (
          <SoloBar
            full={full}
            exitRef={exitSolo}
            onFull={() => setFull(!full)}
            onExit={() => changeSolo(false)}
          />
        )}
        <Toolbar
          compact={compact}
          slim={slim}
          job={compact ? null : jobStatus}
          moreRef={more}
          fileName={(job?.file ?? film.file)?.name ?? null}
          length={formatTime(duration)}
          dimensions={(scale) => `${size.width * scale} × ${size.height * scale} px`}
          canUndo={history.canUndo}
          canRedo={history.canRedo}
          canExport={scene !== null && !isBusy && !isExporting}
          onUndo={() => travel('undo')}
          onRedo={() => travel('redo')}
          onResetSettings={() => changeLook(DEFAULT_LOOK)}
          onCloseVideo={() => {
            state.closeVideo();
            setIsMarking(false);
            clearMessage();
            // The button is gone now. In a menu the focus goes back to what opened that.
            if (!slim) strip.current?.focus({ preventScroll: true });
          }}
          onImport={() => fileInput.current?.click()}
          onSolo={() => changeSolo(true)}
          onExport={exportPoster}
        />

        <main className="stage">
          <div
            ref={easel}
            className="easel"
            {...(full && { role: 'region', 'aria-label': 'Poster at full size', tabIndex: 0 })}
            onPointerMove={(event) => {
              // Touch and wheels scroll by themselves; a mouse takes hold of the sheet.
              if (!full || event.pointerType !== 'mouse' || event.buttons !== 1) return;
              event.currentTarget.scrollBy(-event.movementX, -event.movementY);
            }}
          >
            {scene && (
              <Poster
                scene={scene}
                label={`${layoutOf(look.layout).label} poster of ${total} samples over ${formatTime(duration)}${title ? `, titled ${title}` : ''}${isDemo ? '. Synthetic demo' : ''}`}
                marked={!full && !isBusy && (isMarking || preview !== null) ? shown : null}
                held={full ? null : held}
                full={full}
                pixelRatio={pixelRatio}
                onPreview={(index) => setPreview(isBusy ? null : index)}
                onPick={pick}
                onEditTitle={() => {
                  if (solo) return;
                  flushSync(() => setPanel('finish'));
                  titleInput.current?.focus();
                  titleInput.current?.select();
                }}
              />
            )}
          </div>
          {/* Both regions are always there: some screen readers miss one that arrives filled. */}
          <div className="message" data-tone={message?.tone}>
            <p role="status">{message?.tone === 'info' && message.text}</p>
            <p role="alert">{message?.tone === 'error' && message.text}</p>
            {message && (
              <IconButton
                label="Dismiss"
                onFocus={() => setIsMessageFocused(true)}
                onBlur={() => setIsMessageFocused(false)}
                onClick={() => {
                  clearMessage();
                  (solo ? exitSolo : strip).current?.focus({ preventScroll: true });
                }}
              >
                <Icon name="X" size={16} />
              </IconButton>
            )}
          </div>
          {isDragging && (
            <div className="drop">
              <p>Drop a video to sample it. It stays on this device.</p>
            </div>
          )}
        </main>

        <section className="transport" aria-label="Frames">
          {compact && (jobStatus ? <JobStatus {...jobStatus} /> : <Steps {...steps} />)}
          <FilmStrip
            vertical={!compact}
            frames={frames}
            total={total}
            method={look.method}
            index={shown}
            held={held}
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
          paper={paper}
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
