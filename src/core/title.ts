/** What cameras, encoders and download sites add to a file name. */
const TECHNICAL =
  /^(\d{3,4}[pi]|\d{3,4}x\d{3,4}|[248]k|\d{2,3}fps|u?hd|hdr|sdr|[hx]\.?26[45]|hevc|avc|av1|vp[89]|aac|10bit|web-?(dl|rip)|blu-?ray|b[dr]rip)$/i;
const SMALL_WORDS = /^(a|an|and|at|by|for|from|in|of|on|or|the|to|with)$/;

/** A title to start from: `night_ferry-1080p.mp4` becomes `Night Ferry`. */
export function titleFromFile(name: string): string {
  const stem = name.replace(/\.[^.]+$/, '');
  // With real spaces in the name, a hyphen is part of a word.
  const words = stem.split(/\s/.test(stem) ? /[_\s]+/ : /[_.\s-]+/).filter(Boolean);
  const named = words.filter((word) => !TECHNICAL.test(word));
  const kept = named.length > 0 ? named : words;
  const isPlain = !/\p{Lu}/u.test(kept.join(''));
  const title = kept
    // NightFerryCrossing has its capitals for spaces. One alone may be a name such as McKay.
    .map((word) =>
      /(\p{Ll}\p{Lu}.*){2}/u.test(word) ? word.replace(/(\p{Ll})(?=\p{Lu})/gu, '$1 ') : word,
    )
    .map((word, i) =>
      isPlain && (i === 0 || !SMALL_WORDS.test(word))
        ? word.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase())
        : word,
    )
    .join(' ');
  return title.slice(0, 60).trim() || 'Untitled';
}
