export const MIN_SAMPLES = 24;
export const MAX_SAMPLES = 120;
export const MIN_DURATION = 0.2;
export const MAX_DURATION = 6 * 60 * 60;

export function clampSampleCount(count: number): number {
  if (!Number.isFinite(count)) return MIN_SAMPLES;
  return Math.min(MAX_SAMPLES, Math.max(MIN_SAMPLES, Math.round(count)));
}

/**
 * Splits the running time into `count` equal slices and returns the middle of each.
 * Midpoints avoid the first and last instants, where decoders often have no frame.
 */
export function midpoints(duration: number, count: number): number[] {
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new RangeError('Duration must be a positive, finite number of seconds.');
  }
  return Array.from({ length: count }, (_, i) => ((i + 0.5) / count) * duration);
}

/** `midpoints` for a number of samples within the allowed range. */
export const sampleTimes = (duration: number, count: number): number[] =>
  midpoints(duration, clampSampleCount(count));

/** `m:ss.t` below an hour, `h:mm:ss` from an hour up. */
export function formatTime(seconds: number): string {
  const tenths = Math.floor(Math.max(0, seconds) * 10 + 1e-6);
  const whole = Math.floor(tenths / 10);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}.${tenths % 10}`;
}

/** Reads `75`, `1:15`, `1:15.5` or `1:02:03` as seconds, or returns `null`. */
export function parseTime(text: string): number | null {
  const parts = text.trim().replace(',', '.').split(':');
  if (parts.length > 3 || !parts.every((part) => /^\d+(\.\d*)?$/.test(part))) return null;
  // Only the last part may have a fraction, and only the first may be 60 or more.
  if (parts.slice(0, -1).some((part) => part.includes('.'))) return null;
  if (parts.slice(1).some((part) => Number(part) >= 60)) return null;
  return parts.reduce((sum, part) => sum * 60 + Number(part), 0);
}
