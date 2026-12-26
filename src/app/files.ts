import { applyParts, type Preset, readPresetFile } from '../doc/presets.ts';
import { DocError } from '../doc/read.ts';
import { MAX_PROJECT_BYTES, readProject } from '../state/projects.ts';
import { write } from '../state/storage.ts';
import { docOf } from '../state/studio.ts';
import { FontError } from '../type/woff2.ts';
import { fonts, keeper, studio } from './context.ts';
import { leaveFor } from './leave.ts';
import { foldFilmPanel, presetsChanged } from './ui.ts';

export const VIDEO_TYPES = 'video/*,.mp4,.m4v,.mov,.webm,.mkv';
export const PROJECT_TYPES = '.frameprint,.json,application/json';
export const FONT_TYPES = '.ttf,.otf,.woff2,font/ttf,font/otf,font/woff2';

/** Opens the file dialog of the system. Resolves with nothing if it is closed without a choice. */
export function chooseFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    Object.assign(input, { type: 'file', accept });
    const end = () => {
      input.remove();
      resolve(input.files?.[0] ?? null);
    };
    input.addEventListener('change', end);
    input.addEventListener('cancel', end);
    // Outside of the page, a browser may forget it before a file has been chosen.
    input.hidden = true;
    document.body.append(input);
    input.click();
  });
}

/** Adds a font and returns its slug, or `null` after telling the user what is wrong with it. */
export async function openFont(file: File): Promise<string | null> {
  try {
    const { slug, family } = await fonts.importFont(file);
    studio.notify('info', `${family} is in the font list now, under your fonts.`);
    return slug;
  } catch (error) {
    const why =
      error instanceof FontError
        ? error.message
        : 'The type tools could not be loaded. Check your connection and try again.';
    studio.notify('error', `${file.name} was not added. ${why}`);
    return null;
  }
}

export async function storePresets(presets: readonly Omit<Preset, 'id'>[]): Promise<boolean> {
  try {
    const createdAt = Date.now();
    for (const [i, { name, parts }] of presets.entries()) {
      const id = crypto.randomUUID();
      await write('presets', { id, name, createdAt: createdAt + i, preset: { name, parts } });
    }
    presetsChanged.set(presetsChanged.get() + 1);
    return true;
  } catch (error) {
    studio.notify(
      'error',
      error instanceof Error ? error.message : 'The preset could not be kept.',
    );
    return false;
  }
}

/** Opens a project, or takes over the presets of a preset file. */
async function openJson(file: File): Promise<void> {
  if (file.size > MAX_PROJECT_BYTES) {
    studio.notify('error', `${file.name} is too large to be a Frameprint project.`);
    return;
  }
  try {
    const source = await file.text();
    // Told apart by their beginning, since both are JSON.
    if (/^\s*\{\s*"type":\s*"frameprint-presets"/.test(source.slice(0, 200))) {
      const presets = readPresetFile(source);
      if (await storePresets(presets)) {
        const [only] = presets;
        const count = presets.length;
        const text = count === 1 ? `Added the preset ${only?.name}.` : `Added ${count} presets.`;
        studio.notify('info', text, {
          label: 'Use it',
          run: () => only && studio.edit(`Look ${only.name}`, (doc) => applyParts(doc, only.parts)),
        });
      }
      return;
    }
    const project = readProject(source);
    await leaveFor(async (isForced) => {
      await keeper.take(project, isForced);
      foldFilmPanel();
      const missing = fonts.missingFamilies(docOf(studio.getState()));
      studio.notify(
        'info',
        missing.length > 0
          ? 'The project is open. It uses an imported font that is not in this browser, so Archivo stands in for it.'
          : 'The project is open. Its video is not part of the file.',
      );
    });
  } catch (error) {
    const why = error instanceof DocError ? error.message : 'The file could not be read.';
    studio.notify('error', `${file.name} was not opened. ${why}`);
  }
}

/** Opens whatever was dropped on the page or chosen: a video, a project, presets or a font. */
export function openFile(file: File): Promise<unknown> {
  if (/\.(ttf|otf|woff2)$/i.test(file.name) || file.type.startsWith('font/')) return openFont(file);
  if (/\.(json|frameprint)$/i.test(file.name) || file.type === 'application/json') {
    return openJson(file);
  }
  const reading = studio.importFile(file);
  foldFilmPanel();
  return reading;
}

export async function importFilm() {
  const file = await chooseFile(VIDEO_TYPES);
  if (file) await openFile(file);
}
