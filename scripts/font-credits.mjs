/**
 * Writes the credits of the bundled fonts from their manifest, src/type/fonts.json:
 * docs/FONTS.md for readers, and the list in public/third-party-licenses.txt.
 *
 *     node scripts/font-credits.mjs
 */
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const fonts = JSON.parse(await read('src/type/fonts.json'));

const CLASSES = {
  sans: 'Sans serif',
  serif: 'Serif',
  slab: 'Slab serif',
  mono: 'Monospaced',
  display: 'Display',
  experimental: 'Experimental',
  blackletter: 'Blackletter',
  script: 'Script',
};
const unknown = fonts.find((font) => !(font.class in CLASSES));
if (unknown) throw new Error(`${unknown.family} has the unknown class ${unknown.class}.`);

const kilobytes = (bytes) => `${Math.round(bytes / 1024)} kB`;
const sizeOf = (font) => font.files.reduce((sum, { bytes }) => sum + bytes, 0);
const cell = (text) => text.replaceAll('|', '\\|');
/** `wght 100 to 900` for every axis, or the number of single styles. */
function stylesOf({ files }) {
  const axes = new Map(files.flatMap((file) => file.axes.map((axis) => [axis.tag, axis])));
  const italic = files.some((file) => file.italic) && files.some((file) => !file.italic);
  const named =
    axes.size > 0
      ? [...axes.values()].map(({ tag, min, max }) => `${tag} ${min} to ${max}`).join(', ')
      : `${files.length} ${files.length === 1 ? 'style' : 'styles'}`;
  return italic ? `${named}, with italic` : named;
}

const foundries = new Set(fonts.map((font) => font.foundry));
const total = fonts.reduce((sum, font) => sum + sizeOf(font), 0);
const sections = Object.entries(CLASSES).map(([id, label]) => {
  const rows = fonts
    .filter((font) => font.class === id)
    .map(
      (font) =>
        `| [${cell(font.family)}](${font.sourceUrl}) | ${cell(font.foundry)} | ${cell(font.designer)} | ${cell(font.version)} | ${stylesOf(font)} | ${font.scripts.join(', ')} | ${kilobytes(sizeOf(font))} |`,
    );
  return `## ${label}\n\n| Family | Foundry | Design | Version | Styles or axes | Scripts | Size |\n|---|---|---|---|---|---|---|\n${rows.join('\n')}`;
});
await writeFile(
  new URL('docs/FONTS.md', root),
  `# Fonts

Frameprint comes with ${fonts.length} font families from ${foundries.size} foundries and designers, ${(total / 1e6).toFixed(1)} MB in all. A font is loaded from the same site when a poster or the font list first shows it.

Every family is licensed under the SIL Open Font License 1.1. Its full license and copyright notice lie beside its files, in \`public/fonts/<family>/LICENSE.txt\`. The app only packs the original files as WOFF2, without metadata of its own. Names, outlines and all other tables stay as they were, except for what the format itself asks for: the checksum of the file and the flag that marks it as packed, both in the table \`head\`, and a digital signature, which cannot be kept. The build compares every table. By [the FAQ of the license](https://openfontlicense.org/ofl-faq/) (2.2.1), such a file is not a modified version, so fonts with a reserved name keep it. Thank you to everyone who drew these typefaces and gave them away.

This page is written by \`scripts/font-credits.mjs\` from \`src/type/fonts.json\`, which also holds the checksum of every file, the copyright line and the reserved names. \`scripts/build-fonts.py\` holds where each file came from.

${sections.join('\n\n')}
`,
);

const [start, end] = ['== Fonts for posters ==\n', '\n== Special Gothic ==\n'];
const path = 'public/third-party-licenses.txt';
const text = await read(path);
const [head, tail] = [text.indexOf(start), text.indexOf(end)];
if (head < 0 || tail < head) throw new Error(`${path} has lost the places for the list.`);
const list = fonts.map(
  (font) => `${font.family}\n  ${font.copyright}\n  ${font.license}, fonts/${font.licenseFile}`,
);
await writeFile(
  new URL(path, root),
  `${text.slice(0, head + start.length)}Each family is licensed under the SIL Open Font License, Version 1.1. Its license lies beside\nits files on this site, at the address given here.\n\n${list.join('\n')}\n${text.slice(tail)}`,
);

// The linter also checks how tables are laid out.
execFileSync('pnpm', ['exec', 'biome', 'format', '--write', 'docs/FONTS.md'], {
  cwd: root,
  stdio: 'inherit',
});
