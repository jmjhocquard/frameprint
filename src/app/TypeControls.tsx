import type { Case, PosterDoc, Voice } from '../doc/document.ts';
import { axesOf, hasItalic, weightsOf } from '../state/fonts.ts';
import type { FontFamily } from '../type/library.ts';
import { useFonts } from './context.ts';
import { FontPicker } from './FontPicker.tsx';
import { type Option, Range, Segments, Toggle } from './fields.tsx';

const CASES: readonly Option<Case>[] = [
  { value: 'as-typed', label: 'As typed' },
  { value: 'upper', label: 'ABC', spoken: 'ABC, all capitals' },
  { value: 'lower', label: 'abc', spoken: 'abc, all small' },
  { value: 'title', label: 'Abc', spoken: 'Abc, capital for each word' },
];
const WEIGHT_NAMES: Record<number, string> = {
  ...{ 100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium' },
  ...{ 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' },
};
/** Steps that suit an axis, whether it goes from 0 to 1 or from 100 to 900. */
const stepOf = (min: number, max: number) => {
  const span = max - min;
  return span > 50 ? 1 : span > 5 ? 0.1 : 0.01;
};

type Change = (label: string, change: Partial<Voice>, key: string) => void;

/**
 * What the letters look like. The same controls set a whole voice and a single element. Resetting
 * one of them goes back to `usual`.
 */
export function TypeControls(props: {
  style: Voice;
  usual: Voice;
  /** The poster with such a change, without making it. */
  preview: (change: Partial<Voice>) => PosterDoc;
  onChange: Change;
}) {
  const { style, usual, onChange } = props;
  const { families } = useFonts();
  const family = families.get(style.font);
  return (
    <>
      <FontPicker
        label="Font"
        value={style.font}
        withFont={(font) => props.preview({ font, axes: {} })}
        // Another font has other axes. The weight goes along as far as it can.
        onChange={(font) => font !== style.font && onChange('Font', { font, axes: {} }, 'font')}
      />
      {family && <FaceControls {...{ family, style, usual, onChange }} />}
      <Range
        label="Letter spacing"
        value={style.tracking}
        {...{ min: -100, max: 400, step: 1, usual: usual.tracking }}
        onChange={(tracking) => onChange('Letter spacing', { tracking }, 'tracking')}
      />
      <Range
        label="Line spacing"
        value={style.leading}
        {...{ min: 0.6, max: 2.4, step: 0.01, usual: usual.leading }}
        onChange={(leading) => onChange('Line spacing', { leading }, 'leading')}
      />
      <Segments
        label="Capitals"
        value={style.case}
        options={CASES}
        onChange={(letters) => onChange('Capitals', { case: letters }, 'case')}
      />
    </>
  );
}

function FaceControls(props: { family: FontFamily; style: Voice; usual: Voice; onChange: Change }) {
  const { family, style, usual, onChange } = props;
  // Weights and axes that suit one font say nothing about another.
  const known = style.font === usual.font ? usual : null;
  const weights = weightsOf(family, style.italic);
  const others = axesOf(family, style).filter(({ axis }) => axis.tag !== 'wght');
  return (
    <>
      {weights.kind === 'axis' ? (
        <Range
          label="Weight"
          value={Math.min(weights.axis.max, Math.max(weights.axis.min, style.weight))}
          {...{
            min: weights.axis.min,
            max: weights.axis.max,
            usual: known?.weight ?? weights.axis.default,
          }}
          step={stepOf(weights.axis.min, weights.axis.max)}
          onChange={(weight) => onChange('Weight', { weight }, 'weight')}
        />
      ) : (
        weights.weights.length > 1 && (
          <Segments
            label="Weight"
            value={String(
              weights.weights.reduce((best, w) =>
                Math.abs(w - style.weight) < Math.abs(best - style.weight) ? w : best,
              ),
            )}
            options={weights.weights.map((w) => ({
              value: String(w),
              label: WEIGHT_NAMES[w] ?? String(w),
            }))}
            onChange={(weight) => onChange('Weight', { weight: Number(weight) }, 'weight')}
          />
        )
      )}
      {hasItalic(family) && (
        <Toggle
          label="Italic"
          value={style.italic}
          onChange={(italic) => onChange('Italic', { italic }, 'italic')}
        />
      )}
      {others.map(({ axis, value }) => (
        <Range
          key={axis.tag}
          label={axis.name || axis.tag}
          value={value}
          {...{ min: axis.min, max: axis.max, usual: known?.axes[axis.tag] ?? axis.default }}
          step={stepOf(axis.min, axis.max)}
          onChange={(next) =>
            onChange(
              axis.name || axis.tag,
              { axes: { ...style.axes, [axis.tag]: next } },
              `axis-${axis.tag}`,
            )
          }
        />
      ))}
    </>
  );
}
