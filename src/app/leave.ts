import { UnkeptError } from '../state/projects.ts';
import { dialog, leaving } from './ui.ts';

/** Puts something else in the place of the poster. If that would lose it, the user decides. */
export async function leaveFor(go: (isForced: boolean) => Promise<void>): Promise<void> {
  try {
    await go(false);
  } catch (error) {
    if (!(error instanceof UnkeptError)) throw error;
    leaving.set({ go: () => go(true) });
    dialog.set('leave');
  }
}
