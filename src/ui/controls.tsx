import { Field } from '@base-ui/react/field';
import { Fieldset } from '@base-ui/react/fieldset';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { Slider } from '@base-ui/react/slider';
import { type ReactNode, useState } from 'react';
import { MAX_SAMPLES, MIN_SAMPLES } from '../core/sampling.ts';

/** Multiples of twelve always fill the palette grid. */
const SAMPLE_STEP = 12;

export interface Option<T extends string> {
  value: T;
  label: string;
  glyph?: ReactNode;
}

interface ChoiceProps<T extends string> {
  legend: string;
  className: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  hint?: string;
  children?: ReactNode;
}

export function Choice<T extends string>(props: ChoiceProps<T>) {
  const { legend, className, value, options, onChange, hint, children } = props;
  return (
    <Field.Root>
      <Fieldset.Root
        className="field"
        render={
          <RadioGroup value={value} onValueChange={(next) => onChange(next as unknown as T)} />
        }
      >
        <Fieldset.Legend className="field-label">{legend}</Fieldset.Legend>
        <div className={`options ${className}`}>
          {options.map((option) => (
            <Field.Item key={option.value} className="option-item">
              <Field.Label className="option">
                <Radio.Root value={option.value} className="option-control" />
                {option.glyph}
                <span className="option-label">{option.label}</span>
              </Field.Label>
            </Field.Item>
          ))}
          {children}
        </div>
        {hint && <Field.Description className="hint">{hint}</Field.Description>}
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
      className="field slider"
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
      <Slider.Value className="data" />
      <Slider.Control className="slider-control">
        <Slider.Track className="slider-track">
          <Slider.Indicator className="slider-fill" />
          <Slider.Thumb className="slider-thumb" />
        </Slider.Track>
      </Slider.Control>
    </Slider.Root>
  );
}
