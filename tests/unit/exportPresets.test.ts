import { describe, expect, it } from 'vitest';
import { defaultDoc } from '../../src/doc/document.ts';
import {
  EXPORT_PRESETS,
  type ExportPreset,
  matching,
  readExportPresets,
  sheetFor,
} from '../../src/state/exportPresets.ts';
import { DEFAULT_EXPORT } from '../../src/state/exports.ts';

const { format } = defaultDoc('A');
const [shop, home] = EXPORT_PRESETS as [ExportPreset, ExportPreset];

describe('ways of exporting', () => {
  it('change the sheet only where they have to', () => {
    expect(sheetFor(home, format)).toBeNull();
    expect(sheetFor(shop, { ...format, bleed: 0, dpi: 150 })).toEqual({ bleed: 3, dpi: 300 });
    // A bleed that is larger than needed stays.
    expect(sheetFor(shop, { ...format, bleed: 5, dpi: 150 })).toEqual({ bleed: 5, dpi: 300 });
    expect(sheetFor(shop, { ...format, bleed: 5, dpi: 300 })).toBeNull();
  });

  it('leave the resolution of a sheet that is measured in pixels', () => {
    const screen = { ...format, unit: 'px', width: 1080, height: 1350, dpi: 72 } as const;
    expect(sheetFor({ ...shop, bleed: 0 }, screen)).toBeNull();
  });

  it('are recognized by what they do', () => {
    expect(matching(EXPORT_PRESETS, home.settings, format)?.name).toBe('Print at home');
    expect(matching(EXPORT_PRESETS, shop.settings, { ...format, bleed: 0 })).toBeUndefined();
    expect(matching(EXPORT_PRESETS, DEFAULT_EXPORT, format)).toBeUndefined();
  });

  it('come back from the store, and damaged ones do not', () => {
    const stored = JSON.parse(JSON.stringify([shop]));
    expect(readExportPresets(stored)).toEqual([shop]);
    expect(readExportPresets([{ ...shop, dpi: 1e9 }])).toEqual([]);
    expect(readExportPresets('nonsense')).toEqual([]);
    expect(readExportPresets(undefined)).toEqual([]);
  });
});
