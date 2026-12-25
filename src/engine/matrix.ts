/**
 * The color matrix of a video that does not name one. Small pictures come from standard definition,
 * and players read them so. A wrong guess shifts saturated colors by up to 20 levels.
 */
export const matrixFor = (width: number, height: number): 'bt709' | 'smpte170m' =>
  width >= 1280 || height > 576 ? 'bt709' : 'smpte170m';

/** Fills in what a video leaves open. Decoders heed a color space only if it is complete. */
export const completeColors = (
  { primaries, transfer, matrix, fullRange }: VideoColorSpaceInit,
  width: number,
  height: number,
): VideoColorSpaceInit => ({
  primaries: primaries ?? 'bt709',
  transfer: transfer ?? 'bt709',
  // Two names for the same matrix, of which Firefox knows only one.
  matrix: matrix === 'bt470bg' ? 'smpte170m' : (matrix ?? matrixFor(width, height)),
  fullRange: fullRange ?? false,
});
