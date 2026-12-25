import { chroma, type Lab, parseHex, type Rgb } from '../core/color.ts';
import type { PaletteColor } from '../poster/palette.ts';

export const PALETTE_FILES = {
  css: { label: 'CSS', note: 'Custom properties', extension: 'css', mime: 'text/css' },
  json: {
    label: 'JSON',
    note: 'HEX, RGB, OKLCH, share',
    extension: 'json',
    mime: 'application/json',
  },
  gpl: { label: 'GPL', note: 'GIMP, Inkscape, Krita', extension: 'gpl', mime: 'text/plain' },
  ase: { label: 'ASE', note: 'Adobe apps', extension: 'ase', mime: 'application/octet-stream' },
} as const;
export type PaletteFile = keyof typeof PALETTE_FILES;

const fromHex = (hex: string) => parseHex(hex) as Rgb;
export const rgbText = (hex: string) => fromHex(hex).join(', ');

/** As CSS writes it, such as `oklch(62.1% 0.134 41.2)`. */
export function oklchText(lab: Lab): string {
  const c = chroma(lab);
  const hue = c < 0.0005 ? 0 : ((Math.atan2(lab[2], lab[1]) * 180) / Math.PI + 360) % 360;
  return `oklch(${(lab[0] * 100).toFixed(1)}% ${c.toFixed(3)} ${hue.toFixed(1)})`;
}

/** Adobe Swatch Exchange: a signature, a version, and one block for every color. */
function ase(colors: readonly PaletteColor[]): Uint8Array {
  const blocks = colors.map(({ hex }) => {
    const name = `${hex.toUpperCase()}\0`;
    const body = new DataView(new ArrayBuffer(2 + name.length * 2 + 4 + 12 + 2));
    body.setUint16(0, name.length);
    for (let i = 0; i < name.length; i++) body.setUint16(2 + i * 2, name.charCodeAt(i));
    const at = 2 + name.length * 2;
    for (const [i, c] of [...'RGB '].entries()) body.setUint8(at + i, c.charCodeAt(0));
    for (const [i, v] of fromHex(hex).entries()) body.setFloat32(at + 4 + i * 4, v / 255);
    // 2: an ordinary color, neither global nor a spot color
    body.setUint16(at + 16, 2);
    return new Uint8Array(body.buffer);
  });
  const out = new Uint8Array(12 + blocks.reduce((sum, block) => sum + block.length + 6, 0));
  const view = new DataView(out.buffer);
  out.set([0x41, 0x53, 0x45, 0x46, 0, 1, 0, 0]);
  view.setUint32(8, blocks.length);
  let at = 12;
  for (const block of blocks) {
    view.setUint16(at, 1);
    view.setUint32(at + 2, block.length);
    out.set(block, at + 6);
    at += block.length + 6;
  }
  return out;
}

export function paletteFile(
  kind: PaletteFile,
  colors: readonly PaletteColor[],
  title: string,
): Blob {
  const name = title.replace(/[\r\n*/]+/g, ' ').trim() || 'Frameprint';
  const content = {
    css: () =>
      `/* ${name} */\n:root {\n${colors.map(({ hex }, i) => `  --film-${i + 1}: ${hex};`).join('\n')}\n}\n`,
    json: () =>
      `${JSON.stringify(
        {
          name,
          colors: colors.map(({ hex, lab, share }) => ({
            ...{ hex, rgb: [...fromHex(hex)], oklch: oklchText(lab) },
            share: Number(share.toFixed(4)),
          })),
        },
        null,
        2,
      )}\n`,
    gpl: () =>
      `GIMP Palette\nName: ${name}\nColumns: ${Math.min(16, colors.length)}\n#\n${colors.map(({ hex }) => `${[...fromHex(hex)].map((v) => String(v).padStart(3)).join(' ')}\t${hex.toUpperCase()}`).join('\n')}\n`,
    ase: () => ase(colors) as BlobPart,
  }[kind]();
  return new Blob([content], { type: PALETTE_FILES[kind].mime });
}
