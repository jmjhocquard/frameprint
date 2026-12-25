import { describe, expect, it } from 'vitest';
import { titleFromFile } from '../../src/core/title.ts';

describe('a title from the name of a file', () => {
  it.each([
    ['tears_of_steel_720p.mov', 'Tears of Steel'],
    ['sintel_trailer-1080p.mp4', 'Sintel Trailer'],
    ['BigBuckBunny_320x180.mp4', 'Big Buck Bunny'],
    ['night_ferry.final.mp4', 'Night Ferry Final'],
    ['Spider-Man at the Sea.webm', 'Spider-Man at the Sea'],
    ['the-wind-in-the-willows.x264.1080p.webm', 'The Wind in the Willows'],
    ['McKay.mp4', 'McKay'],
    ['1080p.mp4', '1080p'],
    ['IMG_1234.MOV', 'IMG 1234'],
    ['夜.mp4', '夜'],
    ['élan vital.mp4', 'Élan Vital'],
    ['.mp4', 'Untitled'],
  ])('makes a title of %s', (name, title) => {
    expect(titleFromFile(name)).toBe(title);
  });
});
