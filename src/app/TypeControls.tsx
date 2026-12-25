import type { Case, Voice } from '../doc/document.ts';
import { axesOf, hasItalic, weightsOf } from '../state/fonts.ts';
import type { FontFamily } from '../type/library.ts';
import { useFonts } from './context.ts';
import { FontPicker } from './FontPicker.tsx';
import { Range, Segments, Toggle } from './fields.tsx';

const CASES: readonly { value: Case; label: string }[] = [
  { value: 'as-typed', label: 'As typed' },
  { value: 'upper', label: 'ABC' },
  { value: 'lower', label: 'abc' },
  { value: 'title', label: 'Abc' },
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

/** What the letters look like. The same controls set a whole voice and a single element. */
export function TypeControls({ style, onChange }: { style: Voice; onChange: Change }) {
  const { families } = useFonts();
  const family = families.get(style.font);
  return (
    <>
      <FontPicker
        label="Font"
        value={style.font}
        // Another font has other axes. The weight goes along as far as it can.
        onChange={(font) => onChange('Font', { font, axes: {} }, 'font')}
      />
      {family && <FaceControls {...{ family, style, onChange }} />}
      <Range
        label="Letter spacing"
        value={style.tracking}
        {...{ min: -100, max: 400, step: 1, usual: 0 }}
        onChange={(tracking) => onChange('Letter spacing', { tracking }, 'tracking')}
      />
      <Range
        label="Line spacing"
        value={style.leading}
        {...{ min: 0.6, max: 2.4, step: 0.01, usual: 1.2 }}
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

function FaceControls(props: { family: FontFamily; style: Voice; onChange: Change }) {
  const { family, style, onChange } = props;
  const weights = weightsOf(family, style.italic);
  const others = axesOf(family, style).filter(({ axis }) => axis.tag !== 'wght');
  return (
    <>
      {weights.kind === 'axis' ? (
        <Range
          label="Weight"
          value={Math.min(weights.axis.max, Math.max(weights.axis.min, style.weight))}
          {...{ min: weights.axis.min, max: weights.axis.max, usual: weights.axis.default }}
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
          {...{ min: axis.min, max: axis.max, usual: axis.default }}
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
