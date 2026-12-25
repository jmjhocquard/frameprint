/** Compresses in the zlib format, which PNG and PDF both use. */
export async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The bytes in a `data:` URL. */
export function bytesOf(href: string): Uint8Array {
  const comma = href.indexOf(',');
  if (!href.startsWith('data:') || !href.slice(0, comma).endsWith(';base64')) {
    throw new Error('This picture is not part of the poster.');
  }
  const binary = atob(href.slice(comma + 1));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** Size and number of color channels of a JPEG, from its frame header. */
export function jpegInfo(data: Uint8Array): { width: number; height: number; channels: number } {
  if (data[0] !== 0xff || data[1] !== 0xd8) throw new Error('This picture is not a JPEG.');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let at = 2;
  while (at + 9 < data.length) {
    if (data[at] !== 0xff) break;
    const marker = data[at + 1] as number;
    // Fill bytes may stand before a marker.
    if (marker === 0xff) at++;
    else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return {
        height: view.getUint16(at + 5),
        width: view.getUint16(at + 7),
        channels: data[at + 9] as number,
      };
    } else at += 2 + view.getUint16(at + 2);
  }
  throw new Error('This JPEG has no frame.');
}
