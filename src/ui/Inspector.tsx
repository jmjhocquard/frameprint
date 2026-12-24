import { Field } from '@base-ui/react/field';
import { Tabs } from '@base-ui/react/tabs';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { CopyIcon } from '@phosphor-icons/react/dist/csr/Copy';
import { EyedropperIcon } from '@phosphor-icons/react/dist/csr/Eyedropper';
import { FrameCornersIcon } from '@phosphor-icons/react/dist/csr/FrameCorners';
import { SquaresFourIcon } from '@phosphor-icons/react/dist/csr/SquaresFour';
import { TextAaIcon } from '@phosphor-icons/react/dist/csr/TextAa';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import {
  composePoster,
  type Layout,
  type Measure,
  type Method,
  type PosterInput,
  type RatioId,
} from '../core/compose.ts';
import { type Frame, frameHex } from '../core/film.ts';
import { Choice, SampleSlider } from './controls.tsx';
import { IconButton } from './IconButton.tsx';
import { toCanvas } from './pixels.ts';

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

const LAYOUTS: readonly { value: Layout; label: string }[] = [
  { value: 'vertical', label: 'Vertical' },
  { value: 'horizontal', label: 'Horizontal' },
  { value: 'grid', label: 'Palette grid' },
];
const RATIOS: readonly RatioId[] = ['2:3', '3:4', '1:1', '4:3', '16:9'];
const METHODS: readonly { value: Method; label: string }[] = [
  { value: 'average', label: 'Average' },
  { value: 'dominant', label: 'Dominant' },
];
const PAPERS: readonly { value: string; label: string }[] = [
  { value: '#f1f0e4', label: 'Ivory' },
  { value: '#ffffff', label: 'White' },
  { value: '#b4b5b2', label: 'Gray' },
  { value: '#242628', label: 'Charcoal' },
];

export type Panel = 'frame' | 'layout' | 'format' | 'finish';

interface InspectorProps {
  compact: boolean;
  frame: Frame | undefined;
  poster: PosterInput;
  measure: Measure;
  busy: boolean;
  sampleCount: number;
  panel: Panel;
  titleRef: RefObject<HTMLInputElement | null>;
  onPanel: (panel: Panel) => void;
  onTitle: (title: string) => void;
  onLook: (change: Partial<Look>) => void;
  onSampleCount: (count: number) => void;
}

function Picture({ frame }: { frame: Frame | undefined }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !frame) return;
    const source = toCanvas(frame.pixels);
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext('2d')?.drawImage(source, 0, 0);
  }, [frame]);
  return <canvas ref={ref} className="picture" role="img" aria-label="Sampled picture" />;
}

function CopyColor({ name, hex }: { name: string; hex: string }) {
  const [result, setResult] = useState<{ hex: string; ok: boolean } | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(hex);
      setResult({ hex, ok: true });
    } catch {
      setResult({ hex, ok: false });
    }
  };
  const shown = result?.hex === hex ? result : null;
  return (
    <>
      <IconButton label={`Copy ${name} ${hex}`} onClick={copy}>
        {!shown && <CopyIcon size={18} />}
        {shown?.ok && <CheckIcon size={18} weight="bold" />}
        {shown && !shown.ok && <WarningCircleIcon size={18} />}
      </IconButton>
      <span className="visually-hidden" role="status">
        {shown && (shown.ok ? `Copied ${hex}` : 'Copy failed')}
      </span>
    </>
  );
}

/** The two readings of the current frame are also the choice between them. */
function FramePanel({ frame, poster, onLook }: InspectorProps) {
  return (
    <>
      <Picture frame={frame} />
      <Choice
        legend="Frame color"
        className="methods"
        value={poster.method}
        onChange={(method) => onLook({ method })}
        options={METHODS.map(({ value, label }) => {
          const hex = frame && frameHex(frame, value);
          return {
            value,
            label,
            content: (
              <>
                <span className="reading" style={{ background: hex }} />
                <span className="reading-name">
                  {label}
                  <span className="secondary number">
                    {hex}
                    {frame && value === 'dominant' && (
                      <span className="share">{Math.round(frame.dominantShare * 100)}%</span>
                    )}
                  </span>
                </span>
              </>
            ),
            action: hex && <CopyColor name={label.toLowerCase()} hex={hex} />,
          };
        })}
      />
    </>
  );
}

/** Each arrangement is drawn from the film's own colors, in the current format. */
function LayoutPanel({ poster, measure, onLook }: InspectorProps) {
  const options = useMemo(
    () =>
      LAYOUTS.map(({ value, label }) => {
        const scene = composePoster({ ...poster, layout: value }, measure);
        return {
          value,
          label,
          content: (
            <>
              <svg
                className="miniature"
                viewBox={`0 0 ${scene.width} ${scene.height}`}
                aria-hidden="true"
              >
                <rect width={scene.width} height={scene.height} fill={scene.background} />
                <g shapeRendering="crispEdges">
                  {scene.cells.map((c) => (
                    <rect key={c.index} x={c.x} y={c.y} width={c.w} height={c.h} fill={c.fill} />
                  ))}
                </g>
              </svg>
              <span>{label}</span>
            </>
          ),
        };
      }),
    [poster, measure],
  );
  return (
    <Choice
      legend="Arrangement"
      className="layouts"
      value={poster.layout}
      options={options}
      onChange={(layout) => onLook({ layout })}
    />
  );
}

function FormatPanel({ poster, busy, sampleCount, onLook, onSampleCount }: InspectorProps) {
  return (
    <>
      <Choice
        legend="Format"
        className="ratios"
        value={poster.ratio}
        onChange={(ratio) => onLook({ ratio })}
        options={RATIOS.map((value) => ({
          value,
          label: value,
          content: (
            <>
              <span className="ratio-glyph" style={{ '--ratio': value.replace(':', ' / ') }} />
              <span className="number">{value}</span>
            </>
          ),
        }))}
      />
      <SampleSlider value={sampleCount} disabled={busy} onCommit={onSampleCount} />
    </>
  );
}

function FinishPanel({ poster, titleRef, onTitle, onLook }: InspectorProps) {
  const isPreset = PAPERS.some((paper) => paper.value === poster.background);
  return (
    <>
      <Field.Root className="field title-field">
        <Field.Label className="field-label">Title</Field.Label>
        <Field.Control
          ref={titleRef}
          className="title-input"
          value={poster.title}
          onValueChange={onTitle}
          maxLength={60}
          placeholder="No title"
          autoComplete="off"
          spellCheck={false}
        />
      </Field.Root>
      <Choice
        legend="Paper"
        className="papers"
        value={isPreset ? poster.background : null}
        onChange={(background) => onLook({ background })}
        options={PAPERS.map(({ value, label }) => ({
          value,
          label,
          content: <span className="paper-chip" style={{ background: value }} />,
        }))}
      >
        <label
          className="option custom"
          data-active={!isPreset || undefined}
          title="Custom paper color"
        >
          <input
            type="color"
            aria-label="Custom paper color"
            value={poster.background}
            onChange={(event) => onLook({ background: event.currentTarget.value })}
          />
          {isPreset ? (
            <EyedropperIcon size={18} aria-hidden="true" />
          ) : (
            <span className="paper-chip" style={{ background: poster.background }} />
          )}
        </label>
      </Choice>
    </>
  );
}

const PANELS: readonly {
  id: Panel;
  label: string;
  icon: ReactNode;
  Content: (props: InspectorProps) => ReactNode;
}[] = [
  { id: 'frame', label: 'Color', icon: <EyedropperIcon size={22} />, Content: FramePanel },
  { id: 'layout', label: 'Layout', icon: <SquaresFourIcon size={22} />, Content: LayoutPanel },
  { id: 'format', label: 'Format', icon: <FrameCornersIcon size={22} />, Content: FormatPanel },
  { id: 'finish', label: 'Finish', icon: <TextAaIcon size={22} />, Content: FinishPanel },
];

export function Inspector(props: InspectorProps) {
  const { compact, panel, onPanel } = props;
  if (!compact) {
    return (
      <aside className="inspector" aria-label="Inspector">
        {PANELS.map(({ id, Content }) => (
          <div key={id} className={`panel panel-${id}`}>
            <Content {...props} />
          </div>
        ))}
      </aside>
    );
  }
  return (
    <Tabs.Root
      className="inspector compact"
      render={<aside aria-label="Inspector" />}
      value={panel}
      onValueChange={(next) => onPanel(next as Panel)}
    >
      {PANELS.map(({ id, Content }) => (
        <Tabs.Panel key={id} value={id} className={`panel panel-${id}`}>
          <Content {...props} />
        </Tabs.Panel>
      ))}
      <Tabs.List className="tools" activateOnFocus aria-label="Tools">
        {PANELS.map(({ id, label, icon }) => (
          <Tabs.Tab key={id} value={id} className="tool">
            {icon}
            {label}
          </Tabs.Tab>
        ))}
      </Tabs.List>
    </Tabs.Root>
  );
}
