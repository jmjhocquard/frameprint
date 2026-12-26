import { readSetting, writeSetting } from '../state/storage.ts';
import {
  type Atom,
  columnWidth,
  filmHeight,
  isColumnOpen,
  isFrameLarge,
  panelWidth,
  room,
  sheetShare,
  singleKeys,
} from './ui.ts';

/** How far a part of the workspace can be stretched, and by how much for one press of a key. */
export interface Reach {
  /** What the size is stored under. */
  setting: string;
  size: Atom<number | null>;
  least: number;
  most: number;
  usual: number;
  step: number;
}
export const FILM: Reach = {
  ...{ setting: 'film-height', size: filmHeight, least: 64, most: 320, usual: 94, step: 8 },
};
export const PANEL: Reach = {
  ...{ setting: 'panel-width', size: panelWidth, least: 240, most: 720, usual: 296, step: 16 },
};
/** The same edge on a large screen, where three looks stand side by side to begin with. */
export const WIDE_PANEL: Reach = { ...PANEL, usual: 416 };
export const COLUMN: Reach = {
  ...{ setting: 'column-width', size: columnWidth, least: 224, most: 400, usual: 272, step: 16 },
};
/** In hundredths of the height of the window: as high as the film, so that the poster stays in place. */
export const SHEET: Reach = {
  ...{ setting: 'sheet-share', size: sheetShare, least: 24, most: 72, usual: 40, step: 4 },
};
const REACHES = [FILM, PANEL, COLUMN, SHEET];

export const within = ({ least, most }: Reach, size: number) =>
  Math.round(Math.min(most, Math.max(least, size)));

/** Puts everything back as it was left. A setting that makes no sense is passed over. */
export async function restoreWorkspace() {
  const [keys, column, frame, light, ...sizes] = await Promise.all([
    readSetting('single-keys'),
    readSetting('column'),
    readSetting('frame-large'),
    readSetting('room'),
    ...REACHES.map(({ setting }) => readSetting(setting)),
  ]);
  singleKeys.set(keys !== false);
  isColumnOpen.set(column !== false);
  isFrameLarge.set(typeof frame === 'boolean' ? frame : null);
  room.set(light === 'dark' ? 'dark' : 'light');
  REACHES.forEach((reach, i) => {
    const size = sizes[i];
    if (typeof size === 'number' && Number.isFinite(size)) reach.size.set(within(reach, size));
  });
}

export function showColumn(isOpen: boolean) {
  isColumnOpen.set(isOpen);
  void writeSetting('column', isOpen);
}
export function showFrameLarge(isLarge: boolean | null) {
  isFrameLarge.set(isLarge);
  void writeSetting('frame-large', isLarge);
}
export function chooseRoom(next: 'light' | 'dark') {
  room.set(next);
  void writeSetting('room', next);
}

/** The usual sizes, with every part in its place. Colors of the room and the keys stay. */
export function resetWorkspace() {
  for (const { size, setting } of REACHES) {
    size.set(null);
    void writeSetting(setting, null);
  }
  showColumn(true);
  showFrameLarge(null);
}
