import { ABSTRACT } from './abstract.ts';
import { CINEMA } from './cinema.ts';
import { COLOR } from './color.ts';
import type { Composition, Group } from './kit.ts';
import { PHOTO } from './photo.ts';
import { ANALYSIS, TYPE } from './type.ts';

const all = [...COLOR, ...PHOTO, ...ABSTRACT, ...TYPE, ...ANALYSIS, ...CINEMA];
/** What a library shows first and last in its groups. The others keep their order in between. */
const FIRST = [
  'contact',
  'hero',
  'dissolve',
  'triptych',
  'shots',
  'strip',
  'rings',
  'coil',
  'slant',
];
const LAST = ['interleave', 'mosaic', 'dial', 'orbits', 'field'];
const rank = ({ id }: Composition) =>
  FIRST.includes(id) ? FIRST.indexOf(id) - FIRST.length : LAST.indexOf(id) + 1;

const GROUPS: readonly Group[] = ['Color', 'Photograph', 'Abstract', 'Type', 'Analysis'];
export const COMPOSITIONS: readonly Composition[] = GROUPS.flatMap((group) =>
  all.filter((own) => own.group === group).sort((p, q) => rank(p) - rank(q)),
);

const byId = new Map(COMPOSITIONS.map((composition) => [composition.id, composition]));

/** A composition by its id. Documents can name one that this version does not have. */
export const compositionOf = (id: string): Composition =>
  byId.get(id) ?? (COMPOSITIONS[0] as Composition);
