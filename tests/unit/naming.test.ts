import { describe, expect, it } from 'vitest';
import { nameAvc, nameSps, nameVp9 } from '../../src/engine/naming.ts';

const bytes = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const hex = (data: Uint8Array | null) => data && Buffer.from(data).toString('hex');

/**
 * Sequence headers that x264 wrote. ffprobe reads the results as BT.601 with everything else as
 * before: size, shape of the pixels, and how many frames are stored out of order.
 */
const UNNAMED = '6764000aacd94627e6c044000003000400000300603c489658';
const NAMED = '6764000aacd94627e6c05a8080832000000300200000030301e244b2c0';

describe('naming the matrix of H.264', () => {
  it('adds it where it is missing', () => {
    expect(hex(nameSps(bytes(UNNAMED), false))).toBe(NAMED);
    // With pixels that are not square, which come first.
    const base = '6742c00ad90627e6ffc000c00104000003000400000300603c489920';
    const named = '6742c00ad90627e6ffc000c0011a8080832000000300200000030301e244c9';
    expect(hex(nameSps(bytes(base), false))).toBe(named);
  });

  it('gives the matrix of BT.470 the name that every browser knows', () => {
    const pal = '6764000aacd94627e6c05a828282a000000300200000030301e244b2c0';
    const named = '6764000aacd94627e6c05a8282832000000300200000030301e244b2c0';
    expect(hex(nameSps(bytes(pal), false))).toBe(named);
  });

  it('leaves what is named', () => {
    expect(nameSps(bytes(NAMED), false)).toBeNull();
  });

  it('adds the whole part about showing the picture where there is none', () => {
    // The same header, cut off before that part.
    const short = bytes('6764000aacd94627e640');
    const named = nameSps(short, true);
    expect(named?.length).toBeGreaterThan(short.length);
    expect(nameSps(named as Uint8Array, true)).toBeNull();
  });

  it('changes only the headers in the record of a file', () => {
    const [sps, pps] = [bytes(UNNAMED), bytes('68ebe3cb22c0')];
    const head = [1, 0x64, 0, 10, 0xff, 0xe1];
    const tail = [1, 0, pps.length, ...pps, 0xfd, 0xf8, 0xf8, 0];
    const record = Uint8Array.from([...head, 0, sps.length, ...sps, ...tail]);
    const next = bytes(NAMED);
    expect([...nameAvc(record, false)]).toEqual([...head, 0, next.length, ...next, ...tail]);
  });

  it('gives back a record that it cannot read', () => {
    for (const broken of [
      [],
      [1, 2, 3],
      [1, 0x64, 0, 10, 0xff, 0xe1, 0, 200, 0x67],
      [1, 0x64, 0, 10, 0xff, 0xe1, 0, 1, 0x67],
    ]) {
      const record = Uint8Array.from(broken);
      expect([...nameAvc(record, false)]).toEqual(broken);
    }
  });
});

describe('naming the matrix of VP9', () => {
  it('fills in the field of a key frame that is open', () => {
    const data = bytes('824983420005');
    expect(nameVp9(data)).toBe(true);
    expect(hex(data)).toBe('824983422005');
    expect(nameVp9(data)).toBe(false);
  });
  it('leaves other frames and other data alone', () => {
    for (const other of ['86000000', '824983', '824983424005', '8a49834200', '00', '']) {
      const data = bytes(other);
      expect(nameVp9(data)).toBe(false);
      expect(hex(data)).toBe(other);
    }
  });
});
