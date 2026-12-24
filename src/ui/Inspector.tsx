import { Button } from '@base-ui/react/button';
import { Field } from '@base-ui/react/field';
import { Tabs } from '@base-ui/react/tabs';
import { type ReactNode, type RefObject, useMemo, useState } from 'react';
import { toHex } from '../core/color.ts';
import { composePoster, type PosterInput, paperHex, usesMethod } from '../core/compose.ts';
import { type Frame, frameHex } from '../core/film.ts';
import type { Measure } from '../core/scene.ts';
import type { Film } from '../state/useFilm.ts';
import { Choice, SampleSlider, Toggle } from './controls.tsx';
import { Icon } from './Icon.tsx';
import { LAYOUTS, type Look, layoutOf, METHODS, PAPERS, RATIOS } from './looks.ts';
import { Artwork } from './Poster.tsx';
import { Steps, type StepsProps } from './Steps.tsx';

export type Panel = 'frame' | 'layout' | 'format' | 'finish';

interface InspectorProps {
  compact: boolean;
  frame: Frame | undefined;
  /** The film whose colors the layouts and papers are shown in. */
  film: Film;
  /** The paper of the poster, as a hex value. */
  paper: string;
  look: Look;
  title: string;
  busy: boolean;
  sampleCount: number;
  panel: Panel;
  titleRef: RefObject<HTMLInputElement | null>;
  steps: StepsProps;
  onPanel: (panel: Panel) => void;
  onTitle: (title: string) => void;
  onLook: (change: Partial<Look>) => void;
  onSampleCount: (count: number) => void;
  onKeepBars: (keep: boolean) => void;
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
      <Button className="copy number" aria-label={`Copy ${name} ${hex}`} onClick={copy}>
        {hex}
        {!shown && <Icon name="Copy" size={14} />}
        {shown?.ok && <Icon name="Check" size={14} />}
        {shown && !shown.ok && <Icon name="WarningCircle" size={14} />}
      </Button>
      <span className="visually-hidden" role="status">
        {shown && (shown.ok ? `Copied ${hex}` : 'Copy failed')}
      </span>
    </>
  );
}

/** The marked frame: its picture, its main colors, and the three single-color readings. */
function FramePanel({ compact, frame, look, steps, onLook }: InspectorProps) {
  const layout = layoutOf(look.layout).label;
  const reading = METHODS.find(({ value }) => value === look.method);
  const share =
    frame && look.method === 'dominant'
      ? `, ${Math.round(frame.dominantShare * 100)}% of this frame`
      : '';
  return (
    <>
      <div className="specimen">
        <div className="picture">
          {frame && <img src={frame.picture} alt="Sampled frame" draggable={false} />}
        </div>
        <div className="mix">
          {frame?.palette.map(({ rgb, share }) => (
            <span key={toHex(rgb)} style={{ background: toHex(rgb), flexGrow: share }} />
          ))}
        </div>
      </div>
      {!compact && <Steps {...steps} />}
      <Choice
        legend="Frame color"
        className="methods"
        value={look.method}
        onChange={(method) => onLook({ method })}
        options={METHODS.map(({ value, label }) => {
          const hex = frame && frameHex(frame, value);
          return {
            value,
            label,
            content: (
              <>
                <span className="reading" style={{ background: hex }} />
                <span className="reading-name">{label}</span>
              </>
            ),
            action: hex && <CopyColor name={label.toLowerCase()} hex={hex} />,
          };
        })}
      />
      <p className="note">
        {`${reading?.meaning}${share}. `}
        {usesMethod(look.layout)
          ? `${layout} is printed in it.`
          : `In ${layout} it only colors the film strip.`}
      </p>
    </>
  );
}

/** At this size more samples only blur, and pictures are costly to draw. */
const MINIATURE_SAMPLES = 24;
/** Miniatures leave their type out, so it needs no room. */
const NO_TYPE: Measure = Object.assign(() => 0, { bearing: () => 0 });

/** Every layout, drawn from the film's own colors in the current format. */
function LayoutPanel({ film, paper, look, title, onLook }: InspectorProps) {
  const { ratio, method } = look;
  // Without a title some layouts place their artwork differently.
  const named = title.trim() !== '';
  const options = useMemo(() => {
    const input: Omit<PosterInput, 'layout'> = {
      ...{ ratio, method, samples: film.frames, duration: film.duration },
      title: named ? 'T' : '',
      synthetic: false,
      // Set below, so that a color dragged in the picker does not draw ten posters per step.
      background: 'var(--paper)',
    };
    const step = film.frames.length / MINIATURE_SAMPLES;
    const few = film.frames.filter((_, i) => Math.floor(i / step) !== Math.floor((i - 1) / step));
    return LAYOUTS.map(({ value, label, description }) => {
      const samples = ['contact', 'squares', 'grid'].includes(value) ? few : film.frames;
      const scene = composePoster({ ...input, samples, layout: value }, NO_TYPE);
      return {
        value,
        label,
        hint: description,
        content: (
          <>
            <span className="miniature">
              <svg
                viewBox={`0 0 ${scene.width} ${scene.height}`}
                style={{ '--ratio': scene.width / scene.height }}
                aria-hidden="true"
              >
                <Artwork scene={{ ...scene, texts: [] }} prefix={`${value}-`} />
              </svg>
            </span>
            <span className="layout-name">{label}</span>
          </>
        ),
      };
    });
  }, [film, ratio, method, named]);
  return (
    <div className="layouts-panel" style={{ '--paper': paper }}>
      <Choice
        legend="Layout"
        className="layouts"
        value={look.layout}
        options={options}
        onChange={(layout) => onLook({ layout })}
      />
      <p className="note">{layoutOf(look.layout).description}.</p>
    </div>
  );
}

function FormatPanel(props: InspectorProps) {
  const { compact, film, look, busy, sampleCount, onLook, onSampleCount, onKeepBars } = props;
  return (
    <>
      <Choice
        legend="Format"
        className="ratios"
        value={look.ratio}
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
      <SampleSlider value={sampleCount} onCommit={onSampleCount} />
      {film.bars !== 'none' && (
        <Toggle
          label={compact ? 'Crop bars' : 'Crop black bars'}
          checked={film.bars === 'left-out'}
          disabled={busy}
          onChange={(leaveOut) => onKeepBars(!leaveOut)}
        />
      )}
    </>
  );
}

function FinishPanel(props: InspectorProps) {
  const { compact, film, paper, look, title, titleRef, onTitle, onLook } = props;
  const preset = PAPERS.find(({ value }) => value === look.background);
  // Two of them are mixed from the whole film.
  const papers = useMemo(
    () => PAPERS.map((option) => ({ ...option, hex: paperHex(option.value, film.frames) })),
    [film],
  );
  return (
    <>
      <Field.Root className="field title-field">
        <Field.Label className="field-label">Title</Field.Label>
        <Field.Control
          ref={titleRef}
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
        legend="Paper"
        className="papers"
        value={preset ? look.background : null}
        onChange={(background) => onLook({ background })}
        options={papers.map(({ value, label, hex }) => ({
          value,
          label,
          content: <span className="paper-chip" style={{ background: hex }} />,
        }))}
      >
        <label
          className="option custom"
          data-active={!preset || undefined}
          title="Custom paper color"
        >
          <input
            type="color"
            aria-label="Custom paper color"
            value={paper}
            onChange={(event) => onLook({ background: event.currentTarget.value })}
          />
          {preset ? (
            <Icon name="Eyedropper" size={18} />
          ) : (
            <span className="paper-chip" style={{ background: look.background }} />
          )}
        </label>
      </Choice>
      {compact && <p className="note">{preset?.label ?? 'Your own color'}.</p>}
    </>
  );
}

const PANELS: readonly {
  id: Panel;
  label: string;
  icon: ReactNode;
  Content: (props: InspectorProps) => ReactNode;
}[] = [
  {
    id: 'layout',
    label: 'Layout',
    icon: <Icon name="SquaresFour" size={22} />,
    Content: LayoutPanel,
  },
  { id: 'frame', label: 'Color', icon: <Icon name="Eyedropper" size={22} />, Content: FramePanel },
  { id: 'finish', label: 'Finish', icon: <Icon name="TextAa" size={22} />, Content: FinishPanel },
  {
    id: 'format',
    label: 'Format',
    icon: <Icon name="FrameCorners" size={22} />,
    Content: FormatPanel,
  },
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
