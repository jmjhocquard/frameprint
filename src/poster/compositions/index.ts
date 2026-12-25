import { ABSTRACT } from './abstract.ts';
import { COLOR } from './color.ts';
import type { Composition } from './kit.ts';
import { PHOTO } from './photo.ts';
import { ANALYSIS, TYPE } from './type.ts';

export const COMPOSITIONS: readonly Composition[] = [
  ...COLOR,
  ...PHOTO,
  ...ABSTRACT,
  ...TYPE,
  ...ANALYSIS,
];

const byId = new Map(COMPOSITIONS.map((composition) => [composition.id, composition]));

/** A composition by its id. Documents can name one that this version does not have. */
export const compositionOf = (id: string): Composition =>
  byId.get(id) ?? (COMPOSITIONS[0] as Composition);
