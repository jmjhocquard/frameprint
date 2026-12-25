/**
 * Small readers for data from files and from the browser's storage, which may be damaged or made to
 * do harm. Each one checks a value and makes a new one from it, or says where the problem is.
 */

export class DocError extends Error {
  /** Where in the document the problem is, such as `elements[3].opacity`. */
  readonly path: string;
  constructor(path: string, problem: string) {
    super(`${path || 'The document'} ${problem}`);
    this.name = 'DocError';
    this.path = path;
  }
}

export type Read<T> = (value: unknown, path: string) => T;
export type Fields = Record<string, unknown>;

export const record: Read<Fields> = (value, path) => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new DocError(path, 'is not an object.');
  }
  return value as Fields;
};
export const num =
  (min: number, max: number): Read<number> =>
  (value, path) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new DocError(path, 'is not a number.');
    }
    if (value < min || value > max) throw new DocError(path, `is not from ${min} to ${max}.`);
    return value;
  };
export const bool: Read<boolean> = (value, path) => {
  if (typeof value !== 'boolean') throw new DocError(path, 'is not true or false.');
  return value;
};
export const text =
  (max: number): Read<string> =>
  (value, path) => {
    if (typeof value !== 'string') throw new DocError(path, 'is not text.');
    if (value.length > max) throw new DocError(path, `is longer than ${max} characters.`);
    // Control characters are not allowed in the SVG and PDF files that this text ends up in.
    return value.replace(/[^\P{Cc}\n\t]|\p{Cs}|[\uFFFE\uFFFF]/gu, '');
  };
export const pattern =
  (form: RegExp, what: string): Read<string> =>
  (value, path) => {
    if (typeof value !== 'string' || !form.test(value)) throw new DocError(path, `is not ${what}.`);
    return value;
  };
export const oneOf =
  <T extends string>(...allowed: readonly T[]): Read<T> =>
  (value, path) => {
    if (!allowed.includes(value as T)) {
      throw new DocError(path, `is not one of ${allowed.join(', ')}.`);
    }
    return value as T;
  };
export const list =
  <T>(read: Read<T>, max: number): Read<T[]> =>
  (value, path) => {
    if (!Array.isArray(value)) throw new DocError(path, 'is not a list.');
    if (value.length > max) throw new DocError(path, `has more than ${max} entries.`);
    return value.map((entry, i) => read(entry, `${path}[${i}]`));
  };
export const orNull =
  <T>(read: Read<T>): Read<T | null> =>
  (value, path) =>
    value === null ? null : read(value, path);
/** For fields that were added later: what was stored without them gets the usual value. */
export const orUsual =
  <T>(read: Read<T>, usual: T): Read<T> =>
  (value, path) =>
    value === undefined ? usual : read(value, path);
/** Reads exactly the named fields. Others are left behind, so nothing unknown gets in. */
export const shape =
  <T extends object>(fields: { [K in keyof T]-?: Read<T[K]> }): Read<T> =>
  (value, path) => {
    const source = record(value, path);
    const entries = Object.entries(fields) as [string, Read<unknown>][];
    return Object.fromEntries(
      entries.map(([key, read]) => [key, read(source[key], path ? `${path}.${key}` : key)]),
    ) as T;
  };
/** The same for objects that name only some of their fields. */
export const partial =
  <T extends object>(fields: { [K in keyof T]-?: Read<T[K]> }): Read<Partial<T>> =>
  (value, path) => {
    const source = record(value, path);
    const entries = Object.entries(fields) as [string, Read<unknown>][];
    return Object.fromEntries(
      entries
        .filter(([key]) => Object.hasOwn(source, key))
        .map(([key, read]) => [key, read(source[key], `${path}.${key}`)]),
    ) as Partial<T>;
  };
export const dictionary =
  <T>(key: RegExp, read: Read<T>, max: number): Read<Record<string, T>> =>
  (value, path) => {
    const entries = Object.entries(record(value, path));
    if (entries.length > max) throw new DocError(path, `has more than ${max} entries.`);
    return Object.fromEntries(
      entries.map(([name, entry]) => {
        // This also keeps out `__proto__`, which starts with neither a letter nor a digit.
        if (!key.test(name)) throw new DocError(path, 'has a name that is not allowed.');
        return [name, read(entry, `${path}.${name}`)];
      }),
    );
  };
