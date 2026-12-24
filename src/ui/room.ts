import type { CSSProperties } from 'react';
import { chroma, fromLab, type Lab, toHex, toLab } from '../core/color.ts';
import type { Frame } from '../core/film.ts';

/** Lightness of each surface. They stay fixed, so text keeps its contrast in any light. */
const SURFACES = { stage: 0.255, panel: 0.215, raised: 0.3, hover: 0.35, line: 0.36 };
/** Most color the walls may take on: enough to notice, too little to skew how a poster looks. */
const SPILL = 0.02;
const LAMP_LIGHTNESS = 0.82;

/**
 * The workspace is lit by the marked frame, the way a screen lights a cinema: every surface
 * leans towards the frame's average color, and marks take its most vivid one.
 */
export function roomLight(frame: Frame | undefined): CSSProperties {
  if (!frame) return {};
  const average = toLab(frame.average);
  const spill = Math.min(1, SPILL / Math.max(1e-6, chroma(average)), 0.35);
  const vars: Record<string, string> = {};
  for (const [name, lightness] of Object.entries(SURFACES)) {
    vars[`--${name}`] = toHex(fromLab([lightness, average[1] * spill, average[2] * spill]));
  }
  const vivid = toLab(frame.vivid);
  const lamp: Lab = [Math.max(LAMP_LIGHTNESS, vivid[0]), vivid[1], vivid[2]];
  vars['--lamp'] = toHex(fromLab(lamp));
  return vars as CSSProperties;
}
