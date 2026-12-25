import type { Element, Field } from '../doc/document.ts';

export const FIELD_NAMES: Record<Field, string> = {
  ...{ title: 'Title', originalTitle: 'Original title', subtitle: 'Subtitle' },
  ...{ director: 'Director', cinematographer: 'Cinematographer', year: 'Year' },
  ...{ runtime: 'Runtime', country: 'Country', credits: 'Credits', notes: 'Notes' },
};
const FIGURE_NAMES = { rule: 'Line', block: 'Block', disc: 'Disc', frame: 'Frame' } as const;

/** What an element is called in the interface. Free text goes by its first words. */
export function nameOf(element: Element): string {
  switch (element.kind) {
    case 'art':
      return 'Artwork';
    case 'picture':
      return 'Picture';
    case 'swatches':
      return 'Palette';
    case 'figure':
      return FIGURE_NAMES[element.figure];
    case 'text': {
      if (element.source === 'facts') return 'Film facts';
      if (element.source !== 'free') return FIELD_NAMES[element.source];
      const words = element.text.replace(/\s+/g, ' ').trim();
      return words ? (words.length > 24 ? `${words.slice(0, 23)}…` : words) : 'Text';
    }
  }
}

/** The name of what is selected, for buttons and headings. */
export const selectionName = (elements: readonly Element[]): string =>
  elements.length === 1 ? nameOf(elements[0] as Element) : `${elements.length} elements`;
