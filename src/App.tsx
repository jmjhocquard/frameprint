import { Button } from '@base-ui/react/button';
import { type DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import { composePoster, type Measure } from './core/compose.ts';
import { createMeasure, download, loadPosterFonts, sceneToPng } from './core/export.ts';
import { frameHex } from './core/film.ts';
import { formatTime } from './core/sampling.ts';
import { exportName, sceneToSvg } from './core/svg.ts';
import { useFilm } from './state/useFilm.ts';
import { Holder } from './ui/Holder.tsx';
import { DEFAULT_LOOK, Inspector, type Look } from './ui/Inspector.tsx';
import { Poster } from './ui/Poster.tsx';

const LAYOUT_NAMES = {
  vertical: 'Vertical color barcode',
  horizontal: 'Horizontal color barcode',
  grid: 'Palette grid',
};

const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

export function App() {
  const state = useFilm();
  const { film, job, notice, title } = state;
  const [look, setLook] = useState<Look>(DEFAULT_LOOK);
  const [position, setPosition] = useState(0.5);
  const [isMarking, setIsMarking] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<{
    tone: 'error' | 'info';
    text: string;
  } | null>(null);
  const [measure, setMeasure] = useState<Measure | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const strip = useRef<HTMLInputElement>(null);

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
  const marked = Math.min(total - 1, Math.floor(position * total));

  const scene = useMemo(() => {
    if (!measure) return null;
    const colors = Array.from({ length: total }, (_, i) => {
      const frame = frames[i];
      return frame ? frameHex(frame, look.method) : null;
    });
    return composePoster({ ...look, colors, duration, title, synthetic: isDemo }, measure);
  }, [measure, frames, total, duration, isDemo, title, look]);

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

  const mark = (index: number) => {
    setPosition((index + 0.5) / total);
    setIsMarking(true);
  };

  const changeLook = (change: Partial<Look>) => {
    setLook((current) => ({ ...current, ...change }));
    setExportStatus(null);
  };

  const importFile = (file: File | undefined) => {
    if (!file) return;
    setExportStatus(null);
    setIsMarking(false);
    rememberFocus();
    void state.importFile(file);
  };

  const exportPoster = async (format: 'svg' | 'png') => {
    if (!scene) return;
    setIsExporting(true);
    setExportStatus(null);
    try {
      const blob =
        format === 'png'
          ? await sceneToPng(scene)
          : new Blob([sceneToSvg(scene, title, await loadPosterFonts())], {
              type: 'image/svg+xml',
            });
      const name = exportName(title, look.ratio, format);
      download(blob, name);
      setExportStatus({ tone: 'info', text: `Exported ${name}` });
    } catch {
      const other = format === 'png' ? 'SVG' : 'PNG';
      const text = `The ${format.toUpperCase()} couldn't be created. Try ${other}.`;
      setExportStatus({ tone: 'error', text });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    // The whole page accepts drops: a miss would make the browser open the file itself.
    // biome-ignore lint/a11y/noStaticElementInteractions: Import video is the keyboard equivalent.
    <div
      className="booth"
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
      <header className="masthead">
        <h1>Frameprint</h1>
        <Button className="button" onClick={() => fileInput.current?.click()}>
          Import video
        </Button>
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
      </header>

      <main className="stage">
        <div className="easel">
          {scene && (
            <Poster
              scene={scene}
              layout={look.layout}
              label={`${LAYOUT_NAMES[look.layout]} of ${total} samples over ${formatTime(duration)}${title ? `, titled ${title}` : ''}${isDemo ? '. Synthetic demo' : ''}`}
              marked={isMarking && !isBusy ? marked : null}
              onMark={mark}
              onLeave={() => setIsMarking(false)}
            />
          )}
        </div>
        <Holder
          frames={frames}
          total={total}
          method={look.method}
          marked={marked}
          job={job}
          notice={notice}
          stripRef={strip}
          onMark={mark}
          onBlur={() => setIsMarking(false)}
          onCancelFocus={() => {
            focusTarget.current = strip.current;
          }}
          onCancel={state.cancel}
          onDismiss={() => {
            state.dismiss();
            strip.current?.focus({ preventScroll: true });
          }}
        />
        {isDragging && (
          <div className="drop">
            <p>Drop a video to sample it. It stays on this device.</p>
          </div>
        )}
      </main>

      <Inspector
        film={film}
        busy={isBusy}
        sampleCount={job?.total ?? film.frames.length}
        title={title}
        look={look}
        exporting={isExporting}
        exportStatus={exportStatus}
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
        onExport={exportPoster}
        onReset={() => {
          state.reset();
          setLook(DEFAULT_LOOK);
          setPosition(0.5);
          setIsMarking(false);
          setExportStatus(null);
        }}
      />
    </div>
  );
}
