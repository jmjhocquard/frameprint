import type { PosterDoc, TextElement } from '../doc/document.ts';
import { styleOf } from '../poster/compose.ts';
import bundled from '../type/fonts.json';
import {
  axisValues,
  FALLBACKS,
  type FaceStyle,
  type FontAxis,
  type FontFamily,
  type FontFile,
  faceKey,
  pickFile,
  type TypeBook,
  typeBook,
} from '../type/library.ts';
import type { Typesetter } from '../type/typesetter.ts';
import {
  type Decompress,
  FontError,
  isSfnt,
  isWoff2,
  MAX_FONT_BYTES,
  unpackWoff2,
} from '../type/woff2.ts';
import { erase, readAll, type StoredFont, write } from './storage.ts';

export const BUNDLED = bundled as unknown as readonly FontFamily[];
export const isLocal = (slug: string): boolean => slug.startsWith('local:');

/** What the font library needs from the outside. Tests bring their own. */
export interface FontTools {
  /** The bytes of a file below `fonts/`. */
  load(file: string): Promise<Uint8Array>;
  start(): Promise<{ typesetter: Typesetter; decompress: Decompress }>;
}

export interface FontState {
  /** `null` until the first font is there. Another one after every font that arrives. */
  book: TypeBook | null;
  /** Bundled families and those that were imported, by slug. */
  families: ReadonlyMap<string, FontFamily>;
  /** Keys of files that are on their way, and of those that could not be loaded. */
  loading: ReadonlySet<string>;
  failed: ReadonlySet<string>;
  /** How often those that failed were asked for again. */
  retries: number;
}

const AXIS_NAMES: Record<string, string> = {
  ...{ wght: 'Weight', wdth: 'Width', opsz: 'Optical size', slnt: 'Slant', ital: 'Italic' },
};

/** Everything about an element that decides which font files it needs. */
const stylesOf = (doc: PosterDoc): { style: FaceStyle; text: string }[] => {
  const texts = doc.elements.filter((e): e is TextElement => e.kind === 'text' && e.visible);
  const all = Object.values(doc.fields).join('');
  return [
    { style: doc.type.display, text: doc.fields.title },
    // The small text also sets what compositions write, and the facts.
    { style: doc.type.text, text: all },
    ...texts.map((e) => ({
      style: styleOf(e, doc.type),
      text: e.source === 'free' ? e.text : e.source === 'facts' ? '' : doc.fields[e.source],
    })),
  ];
};

/** Loads fonts when a poster first uses them, and keeps the typesetter that knows them. */
export class FontLibrary {
  private state: FontState;
  private readonly tools: FontTools;
  private readonly listeners = new Set<() => void>();
  private started: ReturnType<FontTools['start']> | null = null;
  private typesetter: Typesetter | null = null;
  private readonly requests = new Map<string, Promise<void>>();
  private readonly localData = new Map<string, Uint8Array>();
  private readonly faces = new Map<string, Promise<unknown>>();

  constructor(tools: FontTools) {
    this.tools = tools;
    const families = new Map(BUNDLED.map((family) => [family.slug, family]));
    this.state = { book: null, families, loading: new Set(), failed: new Set(), retries: 0 };
  }

  getState = (): FontState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private set(change: Partial<FontState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  private start() {
    this.started ??= this.tools.start().catch((error) => {
      // The next poster tries again, as after a lost connection.
      this.started = null;
      throw error;
    });
    return this.started;
  }

  /** The families that a document needs and their files, the usual one first. */
  private wanted(doc: PosterDoc): { family: FontFamily; file: FontFile }[] {
    const { families } = this.state;
    const found = new Map<string, { family: FontFamily; file: FontFile }>();
    const add = (slug: string, style: FaceStyle) => {
      const family = families.get(slug);
      if (!family) return;
      const file = pickFile(family, style);
      found.set(faceKey(family, file), { family, file });
    };
    const styles = stylesOf(doc);
    for (const { style } of styles) add(style.font, style);
    for (const { style, text } of styles) {
      let left = text;
      for (const slug of [style.font, ...FALLBACKS]) {
        const family = families.get(slug);
        if (!family) continue;
        // Archivo is always there. Other stand-ins come only for letters that nothing else has.
        if (slug !== style.font && slug !== FALLBACKS[0] && !left) break;
        add(slug, style);
        const key = faceKey(family, pickFile(family, style));
        if (!this.typesetter?.has(key)) {
          if (this.state.failed.has(key)) continue;
          break;
        }
        left = this.typesetter.missing(key, left).join('');
      }
    }
    return [...found.values()];
  }

  /** Whether everything a document needs has arrived, or will not. */
  isReady(doc: PosterDoc): boolean {
    if (!this.state.book) return false;
    return this.wanted(doc).every(({ family, file }) => {
      const key = faceKey(family, file);
      return this.typesetter?.has(key) || this.state.failed.has(key);
    });
  }

  /** Loads what a document needs. Fonts for rare letters are known only once others are there. */
  async prepare(doc: PosterDoc): Promise<void> {
    for (let round = 0; round < 1 + FALLBACKS.length; round++) {
      const missing = this.wanted(doc).filter(({ family, file }) => {
        const key = faceKey(family, file);
        return !this.typesetter?.has(key) && !this.state.failed.has(key);
      });
      if (missing.length === 0) return;
      await Promise.all(missing.map(({ family, file }) => this.request(family, file)));
    }
  }

  private request(family: FontFamily, file: FontFile): Promise<void> {
    const key = faceKey(family, file);
    const known = this.requests.get(key);
    if (known) return known;
    const loading = this.load(family, file, key).finally(() => this.requests.delete(key));
    this.requests.set(key, loading);
    return loading;
  }

  private async load(family: FontFamily, file: FontFile, key: string): Promise<void> {
    this.set({ loading: new Set(this.state.loading).add(key) });
    const without = (keys: ReadonlySet<string>) => new Set([...keys].filter((k) => k !== key));
    try {
      const [{ typesetter, decompress }, data] = await Promise.all([
        this.start(),
        this.localData.get(family.slug) ?? this.tools.load(file.file),
      ]);
      typesetter.add(key, isWoff2(data) ? unpackWoff2(data, decompress) : data);
      this.typesetter = typesetter;
      const { families, loading, failed } = this.state;
      // Lines set before this font came are not kept, or they would stay in the stand-in.
      const book = typeBook(typesetter, families);
      this.set({ book, loading: without(loading), failed: without(failed) });
    } catch {
      this.set({
        loading: without(this.state.loading),
        failed: new Set(this.state.failed).add(key),
      });
    }
  }

  /** How many files of a document could not be loaded. Small pictures may need other ones. */
  failuresOf = (doc: PosterDoc): number =>
    this.wanted(doc).filter(({ family, file }) => this.state.failed.has(faceKey(family, file)))
      .length;

  /** Tries files again that could not be loaded. */
  retry(doc: PosterDoc): Promise<void> {
    this.set({ failed: new Set(), retries: this.state.retries + 1 });
    return this.prepare(doc);
  }

  /** Families of a document that are not in this browser, such as imported fonts of a project. */
  missingFamilies(doc: PosterDoc): string[] {
    const slugs = stylesOf(doc).map(({ style }) => style.font);
    return [...new Set(slugs)].filter((slug) => !this.state.families.has(slug));
  }

  /* Fonts of the user */

  /** Adds a font file of the user. It is read here and kept in this browser only. */
  async importFont(file: File): Promise<FontFamily> {
    if (file.size > MAX_FONT_BYTES) throw new FontError('too-large');
    const { typesetter, decompress } = await this.start();
    const packed = new Uint8Array(await file.arrayBuffer());
    if (!isWoff2(packed) && !isSfnt(packed)) throw new FontError('not-a-font');
    let data: Uint8Array;
    try {
      data = isWoff2(packed) ? unpackWoff2(packed, decompress) : packed;
    } catch (error) {
      throw error instanceof FontError ? error : new FontError('not-a-font');
    }
    const id = crypto.randomUUID();
    const name = file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Imported font';
    const family = this.addLocal({ id, name, data }, typesetter);
    // Without a store the font still works until the page is closed.
    await write('fonts', { id, name, data }).catch(() => undefined);
    return family;
  }

  private addLocal({ id, name, data }: StoredFont, typesetter: Typesetter): FontFamily {
    const slug = `local:${id}`;
    const key = `${slug}/Regular`;
    try {
      typesetter.add(key, data);
    } catch {
      throw new FontError('not-a-font');
    }
    const axes: FontAxis[] = Object.entries(typesetter.axesOf(key)).map(([tag, axis]) => ({
      ...{ tag, name: AXIS_NAMES[tag] ?? tag },
      ...{ min: axis.min, default: axis.default, max: axis.max },
    }));
    const hasWeight = axes.some(({ tag }) => tag === 'wght');
    const file: FontFile = {
      ...{ file: '', style: 'Regular', bytes: data.length, width: 100, italic: false, axes },
      weight: hasWeight ? null : 400,
    };
    const family: FontFamily = {
      ...{ slug, family: name, foundry: 'Your fonts', designer: '', sourceUrl: '', version: '' },
      ...{ license: '', licenseFile: '', copyright: '', reservedNames: [], class: 'local' },
      ...{ tags: [], scripts: [], glyphs: 0, files: [file] },
    };
    this.typesetter = typesetter;
    this.localData.set(slug, data);
    const families = new Map(this.state.families).set(slug, family);
    this.set({ families, book: typeBook(typesetter, families) });
    return family;
  }

  /** Brings back the fonts that were imported on earlier visits. */
  async restoreLocal(): Promise<void> {
    const stored = await readAll('fonts').catch((): StoredFont[] => []);
    if (stored.length === 0) return;
    const { typesetter } = await this.start();
    for (const font of stored) {
      if (this.state.families.has(`local:${font.id}`)) continue;
      try {
        this.addLocal(font, typesetter);
      } catch {
        // One damaged font must not take the others along.
      }
    }
  }

  /** Deletes a font of the user. Returns what brings it back, and texts that use it with it. */
  async removeLocal(slug: string): Promise<() => Promise<void>> {
    const families = new Map(this.state.families);
    const family = families.get(slug);
    const data = this.localData.get(slug);
    const { typesetter } = this;
    if (!family || !data || !typesetter) return async () => undefined;
    families.delete(slug);
    this.localData.delete(slug);
    this.set({ families, book: typeBook(typesetter, families) });
    const id = slug.slice('local:'.length);
    await erase('fonts', id).catch(() => undefined);
    return async () => {
      const font = { id, name: family.family, data };
      this.addLocal(font, typesetter);
      await write('fonts', font).catch(() => undefined);
    };
  }

  /** How many texts, or kinds of text, of a document are set in a font. */
  usesOf(doc: PosterDoc, slug: string): number {
    const own = doc.elements.filter((e) => e.kind === 'text' && e.style.font === slug);
    return own.length + [doc.type.display, doc.type.text].filter((v) => v.font === slug).length;
  }

  /* Type samples */

  /** Makes a family usable in the interface itself, for the picker. Returns its CSS name. */
  async showFace(
    family: FontFamily,
    urlOf: (file: string) => string,
    { weight, italic }: Pick<FaceStyle, 'weight' | 'italic'> = { weight: 400, italic: false },
  ): Promise<string> {
    const file = pickFile(family, { font: family.slug, weight, italic, axes: {} });
    const name = `fp-${family.slug}-${file.style}`.replace(/[^\w-]+/g, '-');
    const local = this.localData.get(family.slug);
    if (!this.faces.has(name)) {
      const face = new FontFace(
        name,
        local ? (local as BufferSource) : `url("${urlOf(file.file)}")`,
      );
      document.fonts.add(face);
      this.faces.set(
        name,
        face.load().catch((error) => {
          document.fonts.delete(face);
          this.faces.delete(name);
          throw error;
        }),
      );
    }
    await this.faces.get(name);
    return name;
  }
}

/** The usual values of a family's axes for the controls of the inspector. */
export const axesOf = (
  family: FontFamily,
  style: FaceStyle,
): { axis: FontAxis; value: number }[] => {
  const file = pickFile(family, style);
  const values = axisValues(file, style);
  return file.axes.map((axis) => ({ axis, value: values[axis.tag] as number }));
};

/** Weights a family can be set in: those of its files, or the ends of its axis. */
export function weightsOf(family: FontFamily, italic: boolean) {
  const files = family.files.filter((file) => file.italic === italic);
  const usable = files.length > 0 ? files : family.files;
  const axis = usable.flatMap(({ axes }) => axes).find(({ tag }) => tag === 'wght');
  if (axis) return { kind: 'axis', axis } as const;
  const weights = [...new Set(usable.map(({ weight }) => weight ?? 400))].sort((a, b) => a - b);
  return { kind: 'steps', weights } as const;
}
export const hasItalic = (family: FontFamily): boolean =>
  family.files.some(({ italic }) => italic) && family.files.some(({ italic }) => !italic);

const urlOf = (file: string) => `${import.meta.env.BASE_URL}fonts/${file}`;
export const fontUrl = urlOf;

export const browserTools: FontTools = {
  async load(file) {
    const response = await fetch(urlOf(file));
    if (!response.ok) throw new Error(`The font request failed with ${response.status}.`);
    return new Uint8Array(await response.arrayBuffer());
  },
  async start() {
    const [hb, { Typesetter }, { decompress }] = await Promise.all([
      import('harfbuzzjs'),
      import('../type/typesetter.ts'),
      import('brotli/decompress.js'),
    ]);
    const context = document.createElement('canvas').getContext('2d');
    if (context) context.font = `100px system-ui, 'Noto Sans', Arial, sans-serif`;
    const measure = (text: string) =>
      context ? context.measureText(text).width / 100 : [...text].length * 0.6;
    return {
      typesetter: new Typesetter(hb, measure),
      decompress: (data, size) => decompress(data as never, size),
    };
  },
};
