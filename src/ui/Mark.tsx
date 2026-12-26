/**
 * A sheet with a frame of film cut into its side, which leaves an F. The frame shows the colors of
 * whatever film is open, so the sign is a small print by itself.
 */
export function Mark({ colors, size }: { colors: readonly string[]; size: number }) {
  const width = 11 / Math.max(1, colors.length);
  return (
    <svg
      className="mark"
      width={(size * 20) / 28}
      height={size}
      viewBox="0 0 20 28"
      aria-hidden="true"
    >
      <path fill="currentColor" d="M0 0h20v5H7v7h11v5H7v11H0z" />
      {colors.map((color, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a stripe is nothing but its place
        <path key={i} fill={color} d={`M${9 + width * i} 6h${width}v5h${-width}z`} />
      ))}
    </svg>
  );
}
