import { Button } from '@base-ui/react/button';
import { Collapsible } from '@base-ui/react/collapsible';
import { Field } from '@base-ui/react/field';
import { NumberField } from '@base-ui/react/number-field';
import { Popover } from '@base-ui/react/popover';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { Select } from '@base-ui/react/select';
import { Slider } from '@base-ui/react/slider';
import { Switch } from '@base-ui/react/switch';
import { type ReactNode, useId, useRef, useState } from 'react';
import { fromLab, type Lab, parseHex, toHex, toLab } from '../core/color.ts';
import { oklchText, rgbText } from '../export/palette.ts';
import { intoGamut } from '../poster/palette.ts';
import { Icon, type IconName } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { holdWhilePressed, studio } from './context.ts';
import { useOverPanel } from './overPanel.ts';

/** Units that the browser can write and read by itself, and those that stand behind the field. */
export type Unit = '%' | '°' | 'mm' | 'px' | 'in' | 's' | 'dpi';

const decimalsOf = (step: number) => Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
/** The value as the field writes it. Leaving the field must not count as a change of the rest. */
const asWritten = (value: number, step: number) => Number(value.toFixed(decimalsOf(step)));
function formatOf(step: number, unit?: Unit): Intl.NumberFormatOptions {
  if (unit === '%') {
    return { style: 'percent', maximumFractionDigits: decimalsOf(step * 100) };
  }
  return { maximumFractionDigits: decimalsOf(step), useGrouping: false };
}

const SPOKEN: Partial<Record<Unit, string>> = {
  ...{ '°': 'degrees', mm: 'millimeters', px: 'pixels', in: 'inches', s: 'seconds' },
};
const spokenOf = (text: string, unit?: Unit) =>
  unit && unit !== '%' ? `${text} ${SPOKEN[unit] ?? unit}` : text;

interface NumberInputProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: Unit | undefined;
  /** For things that are counted, of which there are no parts. */
  isWhole?: boolean;
  /** Hides the label, which is still read out, when something next to it says the same. */
  isBare?: boolean;
  disabled?: boolean;
  onChange: (value: number) => void;
}

/** A number to type. The arrow keys change it by a step, with Shift by ten, with Alt by a tenth. */
export function NumberInput(props: NumberInputProps) {
  const { label, value, min, max, step, unit, onChange } = props;
  const { isWhole = false, isBare = false, disabled = false } = props;
  const id = useId();
  const finest = isWhole ? 1 : step / 10;
  const written = asWritten(value, finest);
  const change = (next: number) => {
    const taken = isWhole ? Math.round(next) : next;
    if (taken !== written) onChange(taken);
  };
  return (
    <NumberField.Root
      className={isBare ? 'number-field' : 'number-field labeled'}
      {...{ id, value: written, min, max, step, disabled }}
      smallStep={finest}
      largeStep={step * 10}
      locale="en-US"
      format={formatOf(finest, unit)}
      onValueChange={(next) => next !== null && change(next)}
      // Key presses in quick succession stay one step for undo.
      onValueCommitted={(_, { reason }) => reason !== 'keyboard' && studio.settle()}
    >
      {!isBare && <label htmlFor={id}>{label}</label>}
      <NumberField.Group className="number-box">
        <NumberField.Input className="number" {...(isBare && { 'aria-label': label })} />
        {unit && unit !== '%' && <span className="unit">{unit}</span>}
      </NumberField.Group>
    </NumberField.Root>
  );
}

interface RangeProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** What the reset button goes back to. */
  usual: number;
  unit?: Unit | undefined;
  /** Shown in the place of the lowest value, such as `Auto`. */
  least?: string | undefined;
  isWhole?: boolean;
  disabled?: boolean;
  onChange: (value: number) => void;
}

/** A slider with its value beside it, which can be typed as well. */
export function Range(props: RangeProps) {
  const { label, value, min, max, step, usual, unit, least, onChange } = props;
  const { isWhole = false, disabled = false } = props;
  const id = useId();
  const isUsual = Math.abs(value - usual) < step / 1000;
  const isLeast = least !== undefined && value <= min;
  return (
    <div className="range" data-disabled={disabled || undefined}>
      <span className="range-label" id={id}>
        {label}
      </span>
      {!isUsual && !disabled && (
        <Button
          className="reset"
          aria-label={`Reset ${label.toLowerCase()}`}
          title="Reset"
          onClick={(event) => {
            onChange(usual);
            studio.settle();
            // This button goes away with the change, so the keyboard goes on at the slider.
            const range = event.currentTarget.closest('.range');
            range?.querySelector<HTMLElement>('input[type=range]')?.focus();
          }}
        >
          <Icon name="ArrowCounterClockwise" size={12} />
        </Button>
      )}
      <span className="range-value" data-least={isLeast || undefined}>
        <NumberInput
          isBare
          {...{ label, value, min, max, step, unit, isWhole, disabled, onChange }}
        />
        {/* Lies over the number until that is typed in. */}
        {isLeast && (
          <span className="number least" aria-hidden="true">
            {least}
          </span>
        )}
      </span>
      <Slider.Root
        className="range-slider"
        {...{ min, max, step, value, disabled }}
        locale="en-US"
        format={formatOf(step, unit)}
        largeStep={Math.max(step, step * Math.round((max - min) / step / 10))}
        thumbAlignment="edge"
        aria-labelledby={id}
        onValueChange={(next) => onChange(next)}
      >
        <Slider.Control className="slider-control" onPointerDown={holdWhilePressed}>
          <Slider.Track className="slider-track">
            <Slider.Indicator className="slider-fill" />
            <Slider.Thumb
              className="slider-thumb"
              aria-labelledby={id}
              getAriaValueText={(text) => (isLeast ? (least as string) : spokenOf(text, unit))}
            />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>
    </div>
  );
}

export interface Option<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
  /** What is read out where the label only shows what it means. */
  spoken?: string;
}

interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  options: readonly Option<T>[];
  /** Hides the label where the heading above says the same. */
  isBare?: boolean;
  disabled?: boolean;
  onChange: (value: T) => void;
}

/** A few options side by side. With icons, their names are tooltips and read out. */
export function Segments<T extends string>(props: ChoiceProps<T>) {
  const { label, value, options, isBare = false, disabled = false, onChange } = props;
  const id = useId();
  return (
    <div className={isBare ? 'segments-field bare' : 'segments-field'}>
      <span className={isBare ? 'visually-hidden' : 'field-name'} id={id}>
        {label}
      </span>
      <RadioGroup
        className="segments"
        aria-labelledby={id}
        {...{ value, disabled }}
        onValueChange={(next) => onChange(next as T)}
      >
        {options.map((option) => (
          <Radio.Root
            key={option.value}
            value={option.value}
            className="segment"
            {...(option.icon && { 'aria-label': option.label, title: option.label })}
            {...(option.spoken && { 'aria-label': option.spoken })}
          >
            {option.icon ? <Icon name={option.icon} size={16} /> : option.label}
          </Radio.Root>
        ))}
      </RadioGroup>
    </div>
  );
}

/** Many options, or long ones, in a list that opens. */
export function Picker<T extends string>(props: ChoiceProps<T>) {
  const { label, value, options, isBare = false, disabled = false, onChange } = props;
  const id = useId();
  return (
    <div className="select-field">
      <span className={isBare ? 'visually-hidden' : 'field-name'} id={id}>
        {label}
      </span>
      <Select.Root
        items={options as Option<T>[]}
        {...{ value, disabled }}
        onValueChange={(next) => next !== null && onChange(next as T)}
      >
        <Select.Trigger className="select" aria-labelledby={id}>
          <Select.Value />
          <Select.Icon className="select-icon">
            <Icon name="CaretDown" size={12} />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Positioner className="positioner" sideOffset={4} alignItemWithTrigger={false}>
            <Select.Popup className="menu select-menu">
              <Select.List aria-labelledby={id}>
                {options.map((option) => (
                  <Select.Item key={option.value} value={option.value} className="menu-item">
                    <Select.ItemText>{option.label}</Select.ItemText>
                    <Select.ItemIndicator className="item-check">
                      <Icon name="Check" size={12} />
                    </Select.ItemIndicator>
                  </Select.Item>
                ))}
              </Select.List>
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}

/** Up to three short options are buttons, everything else a list. */
export function Choose<T extends string>(props: ChoiceProps<T>) {
  const letters = props.options.reduce((sum, { label }) => sum + label.length, 0);
  return props.options.length <= 4 && letters <= 26 ? (
    <Segments {...props} />
  ) : (
    <Picker {...props} />
  );
}

interface ToggleProps {
  label: string;
  value: boolean;
  /** A few words on what it does, where the label cannot say it all. */
  note?: string | undefined;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}
export function Toggle({ label, value, note, disabled = false, onChange }: ToggleProps) {
  return (
    <Field.Root className="toggle" disabled={disabled}>
      <Field.Label className="toggle-label">
        {label}
        {note && <span className="note">{note}</span>}
      </Field.Label>
      <Switch.Root className="switch" checked={value} onCheckedChange={onChange}>
        <Switch.Thumb className="switch-thumb" />
      </Switch.Root>
    </Field.Root>
  );
}

interface TextInputProps {
  label: string;
  value: string;
  placeholder?: string | undefined;
  isLong?: boolean;
  isBare?: boolean;
  maxLength?: number;
  /** Names the input, so that other parts can put the cursor into it. */
  field?: string;
  onChange: (value: string) => void;
}
export function TextInput(props: TextInputProps) {
  const { label, value, placeholder, isLong = false, isBare = false, maxLength = 4000 } = props;
  const id = useId();
  const shared = {
    ...{ id, value, placeholder, maxLength, className: 'text-input', autoComplete: 'off' },
    ...(isBare && { 'aria-label': label }),
    ...(props.field && { 'data-field': props.field }),
    onBlur: () => studio.settle(),
  };
  // As high as its lines, so that nothing that was typed is out of sight.
  const rows = Math.min(8, Math.max(2, value.split('\n').length));
  return (
    <div className="text-field">
      {!isBare && (
        <label className="field-name" htmlFor={id}>
          {label}
        </label>
      )}
      {isLong ? (
        <textarea {...shared} rows={rows} onChange={(e) => props.onChange(e.target.value)} />
      ) : (
        <input {...shared} onChange={(e) => props.onChange(e.target.value)} />
      )}
    </div>
  );
}

/** A part of a panel. Those for rarer needs can be closed, and are to begin with. */
export function Section(props: {
  title: string;
  isFolded?: boolean;
  /** In a window of its own, it is the first heading. */
  isFirst?: boolean;
  action?: ReactNode;
  children: ReactNode;
}) {
  const { title, isFolded, isFirst, action, children } = props;
  if (isFolded === undefined) {
    return (
      <section className="section">
        <div className="section-head">
          <h3 aria-level={isFirst ? 2 : undefined}>{title}</h3>
          {action}
        </div>
        <div className="section-body">{children}</div>
      </section>
    );
  }
  return (
    <Collapsible.Root className="section" defaultOpen={!isFolded}>
      <h3>
        <Collapsible.Trigger className="section-trigger">
          {title}
          <Icon name="CaretDown" size={12} />
        </Collapsible.Trigger>
      </h3>
      <Collapsible.Panel className="section-body">{children}</Collapsible.Panel>
    </Collapsible.Root>
  );
}

/* Color */

const HUES = Array.from({ length: 13 }, (_, i) => i / 12);
const labOf = (light: number, chroma: number, hue: number): Lab => [
  ...([light, chroma * Math.cos(hue * Math.PI * 2), chroma * Math.sin(hue * Math.PI * 2)] as const),
];
const cssOf = (lab: Lab) => toHex(fromLab(intoGamut(lab)));
/** Accepts `#1a2b3c`, `1a2b3c`, `abc` and `26, 43, 60`. */
export function readColor(text: string): string | null {
  const plain = text.trim().toLowerCase().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/.test(plain)) return `#${[...plain].map((c) => c + c).join('')}`;
  if (/^[0-9a-f]{6}$/.test(plain)) return `#${plain}`;
  const parts = plain.replace(/^rgb\(|\)$/g, '').split(/[\s,]+/);
  const numbers = parts.map(Number);
  const isRgb =
    parts.length === 3 &&
    parts.every((part) => part !== '') &&
    numbers.every((n) => n >= 0 && n <= 255 && Number.isInteger(n));
  return isRgb ? toHex(numbers as unknown as [number, number, number]) : null;
}

/** A field for a color value. What is typed counts once it is a color. */
function HexInput({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const isWrong = draft !== null && readColor(draft) === null;
  return (
    <input
      className="text-input number"
      aria-label="Color value"
      aria-invalid={isWrong || undefined}
      spellCheck={false}
      autoComplete="off"
      value={draft ?? value.toUpperCase()}
      onChange={(event) => {
        setDraft(event.target.value);
        const hex = readColor(event.target.value);
        if (hex) onChange(hex);
      }}
      onBlur={() => {
        setDraft(null);
        studio.settle();
      }}
    />
  );
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    studio.announce(`Copied ${text}`);
    return true;
  } catch {
    studio.notify('error', 'The browser did not allow copying. Select the value and copy it.');
    return false;
  }
}

/** Light, colorfulness and hue as the eye sees them, with the colors of the film to start from. */
export function ColorPad(props: {
  value: string;
  film: readonly string[];
  onChange: (hex: string) => void;
}) {
  const { value, film, onChange } = props;
  const lab = toLab(parseHex(value) ?? [0, 0, 0]);
  /**
   * Where the sliders were put. A color value is coarser than they are: black and white have no
   * hue, and small steps between dark colors round to the same value.
   */
  const [put, setPut] = useState<{ hex: string; at: readonly [number, number, number] } | null>(
    null,
  );
  const measured = Math.hypot(lab[1], lab[2]);
  const turn = (Math.atan2(lab[2], lab[1]) / (Math.PI * 2) + 1) % 1;
  const [light, chroma, hue] =
    put?.hex === value.toLowerCase()
      ? put.at
      : [lab[0], measured, measured > 0.004 ? turn : (put?.at[2] ?? 0)];
  const set = (...at: [light: number, chroma: number, hue: number]) => {
    const hex = cssOf(labOf(...at));
    setPut({ hex, at });
    onChange(hex);
  };
  const ramp = (colors: string[]) => ({ '--ramp': `linear-gradient(90deg, ${colors.join(', ')})` });
  const channel = (
    name: string,
    at: number,
    max: number,
    colors: string[],
    change: (next: number) => void,
    text: string,
  ) => (
    <Slider.Root
      className="channel"
      {...{ min: 0, max, value: Math.min(max, at), step: max / 200 }}
      thumbAlignment="edge"
      onValueChange={(next) => change(next)}
    >
      <Slider.Label className="field-name">{name}</Slider.Label>
      <Slider.Control className="slider-control" onPointerDown={holdWhilePressed}>
        <Slider.Track className="slider-track ramp" style={ramp(colors)}>
          <Slider.Thumb className="slider-thumb" getAriaValueText={() => text} />
        </Slider.Track>
      </Slider.Control>
    </Slider.Root>
  );
  return (
    <div className="color-pad">
      <div className="color-now">
        <span className="chip large" style={{ background: value }} />
        <HexInput {...{ value, onChange }} />
        <IconButton label="Copy value" onClick={() => void copyText(value)}>
          <Icon name="Copy" size={16} />
        </IconButton>
      </div>
      {channel(
        ...(['Light', light, 1] as const),
        [0, 0.25, 0.5, 0.75, 1].map((l) => cssOf(labOf(l, Math.min(chroma, 0.12), hue))),
        (next) => set(next, chroma, hue),
        `${Math.round(light * 100)}%`,
      )}
      {channel(
        ...(['Colorfulness', chroma, 0.32] as const),
        [0, 0.08, 0.16, 0.24, 0.32].map((c) => cssOf(labOf(light, c, hue))),
        (next) => set(light, next, hue),
        chroma.toFixed(3),
      )}
      {channel(
        ...(['Hue', hue, 0.999] as const),
        HUES.map((h) => cssOf(labOf(Math.max(0.55, light), 0.14, h))),
        (next) => set(light, Math.max(chroma, 0.02), next),
        `${Math.round(hue * 360)}°`,
      )}
      {film.length > 0 && (
        <fieldset className="film-colors">
          <legend className="field-name">From the film</legend>
          {film.map((hex, i) => (
            <Button
              // Two colors of a palette can be the same.
              // biome-ignore lint/suspicious/noArrayIndexKey: their place is all that tells them apart
              key={i}
              className="chip"
              style={{ background: hex }}
              aria-label={`Use ${hex}`}
              onClick={() => {
                onChange(hex);
                studio.settle();
              }}
            />
          ))}
        </fieldset>
      )}
      <dl className="color-values number">
        <div>
          <dt>RGB</dt>
          <dd>{rgbText(value)}</dd>
        </div>
        <div>
          <dt>OKLCH</dt>
          <dd>{oklchText(lab)}</dd>
        </div>
      </dl>
    </div>
  );
}

/** A color that opens a pad to change it. */
export function ColorField(props: {
  label: string;
  value: string;
  film: readonly string[];
  isBare?: boolean;
  onChange: (hex: string) => void;
}) {
  const { label, value, film, isBare = false, onChange } = props;
  const place = useRef<HTMLDivElement>(null);
  const over = useOverPanel(() => place.current);
  return (
    <div className="color-field" ref={place}>
      {!isBare && <span className="field-name">{label}</span>}
      <Popover.Root>
        <Popover.Trigger className="color-trigger" aria-label={`${label}, ${value}`}>
          <span className="chip" style={{ background: value }} />
          <span className="number">{value.toUpperCase()}</span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner className="positioner" collisionPadding={8} {...over.positioner}>
            <Popover.Popup className="popover" aria-label={label} {...over.popup}>
              <ColorPad {...{ value, film, onChange }} />
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
