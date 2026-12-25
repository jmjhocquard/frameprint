import { DPI, type Format, formatProblem, MAX_BLEED } from '../doc/format.ts';
import { bool, list, num, oneOf, orNull, shape, text } from '../doc/read.ts';
import { DEFAULT_EXPORT, type ExportSettings, type FileKind } from './exports.ts';

/** Settings for a file under a name. What they need of the sheet goes with them. */
export interface ExportPreset {
  name: string;
  settings: ExportSettings;
  /** Pixels per inch for sheets measured in millimeters or inches. `null` leaves them. */
  dpi: number | null;
  /** The least bleed in millimeters. A larger one stays. */
  bleed: number;
}

const preset = (
  name: string,
  settings: Partial<ExportSettings>,
  dpi: number | null = null,
  bleed = 0,
): ExportPreset => ({ name, settings: { ...DEFAULT_EXPORT, ...settings }, dpi, bleed });

export const EXPORT_PRESETS: readonly ExportPreset[] = [
  preset('Print shop', { kind: 'pdf', withBleed: true, withMarks: true }, 300, 3),
  preset('Print at home', { kind: 'pdf' }),
  preset('Photo lab', { kind: 'jpeg', quality: 0.95 }, 300),
  preset('Design app', { kind: 'svg' }),
  preset('To share', { kind: 'jpeg', quality: 0.85 }, 100),
];

/** What a preset changes of the sheet, or `null` if the sheet has it already or cannot have it. */
export function sheetFor({ dpi, bleed }: ExportPreset, format: Format): Partial<Format> | null {
  const next = {
    // The size in pixels is what such a sheet is about.
    dpi: format.unit === 'px' ? format.dpi : (dpi ?? format.dpi),
    bleed: Math.max(format.bleed, bleed),
  };
  if (next.dpi === format.dpi && next.bleed === format.bleed) return null;
  return formatProblem({ ...format, ...next }) === null ? next : null;
}

/** The first preset that says the same as these settings, if there is one. */
export const matching = (
  presets: readonly ExportPreset[],
  settings: ExportSettings,
  format: Format,
): ExportPreset | undefined =>
  presets.find(
    (known) =>
      (Object.keys(settings) as (keyof ExportSettings)[]).every(
        (key) => known.settings[key] === settings[key],
      ) && sheetFor(known, format) === null,
  );

const read = list(
  shape<ExportPreset>({
    name: text(100),
    settings: shape<ExportSettings>({
      kind: oneOf<FileKind>('png', 'pdf', 'svg', 'jpeg', 'webp'),
      ...{ isTransparent: bool, withBleed: bool, withMarks: bool },
      quality: num(0.4, 1),
    }),
    dpi: orNull(num(DPI.min, DPI.max)),
    bleed: num(0, MAX_BLEED),
  }),
  100,
);
/** The presets of the user as they were stored. Damaged ones are not worth an error. */
export function readExportPresets(value: unknown): ExportPreset[] {
  try {
    return read(value ?? [], 'presets');
  } catch {
    return [];
  }
}
