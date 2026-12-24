import { Field } from '@base-ui/react/field';
import { Fieldset } from '@base-ui/react/fieldset';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { Slider } from '@base-ui/react/slider';
import { Switch } from '@base-ui/react/switch';
import { type ReactNode, useState } from 'react';
import { MAX_SAMPLES, MIN_SAMPLES } from '../core/sampling.ts';

/** Multiples of twelve always fill the palette grid. */
const SAMPLE_STEP = 12;

export interface Option<T extends string> {
  value: T;
  label: string;
  /** Shown as a tooltip; the label when left out. */
  hint?: string;
  /** Visible content. The label is still read out when it is not part of the content. */
  content: ReactNode;
  /** An action that belongs to the option but does not select it. */
  action?: ReactNode;
}

interface ChoiceProps<T extends string> {
  legend: string;
  className: string;
  value: T | null;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  children?: ReactNode;
}

export function Choice<T extends string>(props: ChoiceProps<T>) {
  const { legend, className, value, options, onChange, children } = props;
  return (
    <Field.Root>
      <Fieldset.Root
        className={`field ${className}`}
        render={<RadioGroup value={value} onValueChange={(next) => onChange(next as T)} />}
      >
        <Fieldset.Legend className="field-label">{legend}</Fieldset.Legend>
        <div className="options">
          {options.map((option) => (
            <Field.Item key={option.value} className="option-item">
              <Field.Label className="option" title={option.hint ?? option.label}>
                <Radio.Root
                  value={option.value}
                  className="option-control"
                  aria-label={option.label}
                />
                {option.content}
              </Field.Label>
              {option.action}
            </Field.Item>
          ))}
          {children}
        </div>
      </Fieldset.Root>
    </Field.Root>
  );
}

interface SampleSliderProps {
  value: number;
  disabled: boolean;
  onCommit: (value: number) => void;
}

/** Shows the count while dragging, but only samples again when the thumb is released. */
export function SampleSlider({ value, disabled, onCommit }: SampleSliderProps) {
  const [draft, setDraft] = useState<number | null>(null);
  return (
    <Slider.Root
      className="field samples"
      min={MIN_SAMPLES}
      max={MAX_SAMPLES}
      step={SAMPLE_STEP}
      largeStep={SAMPLE_STEP * 2}
      value={draft ?? value}
      disabled={disabled}
      thumbAlignment="edge"
      onValueChange={setDraft}
      onValueCommitted={(next) => {
        setDraft(null);
        onCommit(next);
      }}
    >
      <Slider.Label className="field-label">Samples</Slider.Label>
      <Slider.Control className="slider-control">
        <Slider.Track className="slider-track">
          <Slider.Indicator className="slider-fill" />
          <Slider.Thumb className="slider-thumb" />
        </Slider.Track>
      </Slider.Control>
      <Slider.Value className="number slider-value" />
    </Slider.Root>
  );
}

interface ToggleProps {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}

export function Toggle({ label, checked, disabled, onChange }: ToggleProps) {
  return (
    <Field.Root className="toggle">
      <Field.Label className="field-label">{label}</Field.Label>
      <Switch.Root
        className="switch"
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      >
        <Switch.Thumb className="switch-thumb" />
      </Switch.Root>
    </Field.Root>
  );
}
