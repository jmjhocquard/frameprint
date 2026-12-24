import { Button } from '@base-ui/react/button';
import { Field } from '@base-ui/react/field';
import type { Layout, Method, RatioId } from '../core/compose.ts';
import { posterSize } from '../core/compose.ts';
import { formatTime } from '../core/sampling.ts';
import type { Film } from '../state/useFilm.ts';
import { Choice, type Option, SampleSlider } from './controls.tsx';

export interface Look {
  layout: Layout;
  ratio: RatioId;
  method: Method;
  background: string;
}

export const DEFAULT_LOOK: Look = {
  layout: 'vertical',
  ratio: '4:3',
  method: 'average',
  background: '#f1f0e4',
};

const LAYOUTS: readonly Option<Layout>[] = [
  { value: 'vertical', label: 'Vertical', glyph: <span className="glyph glyph-vertical" /> },
  { value: 'horizontal', label: 'Horizontal', glyph: <span className="glyph glyph-horizontal" /> },
  { value: 'grid', label: 'Palette grid', glyph: <span className="glyph glyph-grid" /> },
];

const RATIOS: readonly Option<RatioId>[] = (['2:3', '3:4', '1:1', '4:3', '16:9'] as const).map(
  (value) => ({
    value,
    label: value,
    glyph: <span className="ratio-glyph" style={{ '--ratio': value.replace(':', ' / ') }} />,
  }),
);

const METHODS: readonly Option<Method>[] = [
  { value: 'average', label: 'Average' },
  { value: 'dominant', label: 'Dominant' },
];
const METHOD_HINT: Record<Method, string> = {
  average: 'All pixels in the frame, mixed as light.',
  dominant: 'The most common color group in the frame.',
};

const swatch = (hex: string) => <span className="swatch" style={{ background: hex }} />;
const BACKGROUNDS = [
  { value: '#f1f0e4', label: 'Ivory', glyph: swatch('#f1f0e4') },
  { value: '#ffffff', label: 'White', glyph: swatch('#ffffff') },
  { value: '#b4b5b2', label: 'Gray', glyph: swatch('#b4b5b2') },
  { value: '#242628', label: 'Charcoal', glyph: swatch('#242628') },
] as const;

interface InspectorProps {
  film: Film;
  busy: boolean;
  sampleCount: number;
  title: string;
  look: Look;
  exporting: boolean;
  exportStatus: { tone: 'error' | 'info'; text: string } | null;
  onTitle: (title: string) => void;
  onLook: (change: Partial<Look>) => void;
  onSampleCount: (count: number) => void;
  onExport: (format: 'svg' | 'png') => void;
  onReset: () => void;
}

export function Inspector(props: InspectorProps) {
  const { film, busy, sampleCount, title, look, exporting, exportStatus } = props;
  const { onTitle, onLook, onSampleCount, onExport, onReset } = props;
  const { width, height } = posterSize(look.ratio);
  const isPreset = BACKGROUNDS.some((b) => b.value === look.background);

  return (
    <aside className="inspector" aria-label="Poster settings">
      <div className="source">
        <p className="source-name">{film.file ? film.file.name : 'Built-in demo'}</p>
        <p className="hint">
          {film.file
            ? `${formatTime(film.duration)} long. The file stays on this device.`
            : 'A synthetic color sequence, drawn in your browser. Not a film.'}
        </p>
      </div>

      <div className="settings">
        <Field.Root className="field">
          <Field.Label className="field-label">Title</Field.Label>
          <Field.Control
            className="title-input"
            value={title}
            onValueChange={onTitle}
            maxLength={60}
            placeholder="No title"
            autoComplete="off"
            spellCheck={false}
          />
        </Field.Root>
        <Choice
          legend="Arrangement"
          className="layouts"
          value={look.layout}
          options={LAYOUTS}
          onChange={(layout) => onLook({ layout })}
        />
        <Choice
          legend="Aspect ratio"
          className="ratios"
          value={look.ratio}
          options={RATIOS}
          onChange={(ratio) => onLook({ ratio })}
        />
        <SampleSlider value={sampleCount} disabled={busy} onCommit={onSampleCount} />
        <Choice
          legend="Frame color"
          className="methods"
          value={look.method}
          options={METHODS}
          onChange={(method) => onLook({ method })}
          hint={METHOD_HINT[look.method]}
        />
        <Choice
          legend="Background"
          className="backgrounds"
          value={isPreset ? look.background : ''}
          options={BACKGROUNDS}
          onChange={(background) => onLook({ background })}
        >
          <label className="option custom" data-active={!isPreset || undefined}>
            <input
              type="color"
              value={look.background}
              onChange={(event) => onLook({ background: event.currentTarget.value })}
            />
            <span className="option-label">Custom</span>
          </label>
        </Choice>
      </div>

      <div className="export">
        <div className="export-actions">
          <Button
            className="button primary"
            disabled={busy || exporting}
            focusableWhenDisabled
            onClick={() => onExport('png')}
          >
            Export PNG
          </Button>
          <Button
            className="button"
            disabled={busy || exporting}
            focusableWhenDisabled
            onClick={() => onExport('svg')}
          >
            Export SVG
          </Button>
          <Button className="button plain" onClick={onReset}>
            Reset
          </Button>
        </div>
        <p
          className={`hint export-status ${exportStatus?.tone ?? ''}`}
          role={exportStatus?.tone === 'error' ? 'alert' : 'status'}
        >
          {exportStatus?.text ?? `${width} × ${height} px`}
        </p>
      </div>
    </aside>
  );
}
