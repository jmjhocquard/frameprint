# Poster document

What a user designs is a `PosterDoc`: plain JSON, defined in `src/doc/document.ts`. It is kept apart from the film, from the state of the editor and from anything drawn.

| Part        | Holds                                                                                                                                    |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `version`   | 2                                                                                                                                        |
| `edition`   | 1 or 2: how the poster is drawn where the document leaves something open. Missing means 1                                                |
| `format`    | Width, height and unit (`px`, `mm`, `in`), dots per inch, bleed in millimeters                                                           |
| `paper`     | A hex value, or `film-light` or `film-dark`, which are mixed from the film                                                               |
| `selection` | How samples are chosen: mode, count, in and out points, what to skip, and the moments excluded, included, replaced and reordered by hand |
| `palette`   | How the colors of the film become a palette ([color](COLOR.md))                                                                          |
| `art`       | The composition, the color reading, and the settings of every composition that was used                                                  |
| `layout`    | The scheme, margins, gaps, how much of the sheet the picture takes, and how much the small print says                                    |
| `type`      | The two voices of the poster: `display` for the title, `text` for the rest                                                               |
| `fields`    | What the user says about the film. Nothing is looked up.                                                                                 |
| `elements`  | From back to front: the artwork, texts, pictures, swatches and figures                                                                   |

## Rules

- Places are parts of the sheet from 0 to 1, and sizes of type are parts of its short side. A change of format therefore keeps the design.
- `place` is `null` while the layout places an element. It gets a place of its own when it is moved by hand, and loses it again when it is reset.
- `style` of a text holds only what differs from the layout and the voices.
- Moments are named by their time in seconds. A time counts as a moment of the film if it is within 2 ms of it.
- There is always exactly one artwork.
- The four `selection.skip` rules are on in a new poster and leave out moments that say little. Where too few are left they give way, first the one about repeats, then empty, dark and credits, until `selection.least` moments are left, so a dark or still film has a poster too. In older documents `skipCredits` is off and `least` is 0.

## Files

A project file (`frameprint-project`, version 1) holds a name, the document, and what was read of the film: times, small pictures and colors, never the video. A preset file (`frameprint-presets`, version 1) holds looks, or parts of them.

Every file, and everything read back from the browser's storage, goes through the readers in `src/doc/read.ts`, `src/doc/validate.ts` and `src/state/film.ts`:

- The result is built anew from known fields. Anything unknown is left behind.
- Numbers have a range, texts and lists a greatest length, names and colors a fixed form.
- Pictures have to be JPEG data URLs of limited size. No other address gets in, so a file cannot make the page load something.
- An error names the place, such as `elements[3].opacity is not from 0 to 1.`

## Editions

A document stores only what was changed: `art.params` leaves out every setting that is as usual, and sizes of type, the picture that is chosen and the places of a layout are worked out each time. A better default would therefore change posters that somebody has kept. `edition` prevents that:

- Posters of version 2.0 have no such field and count as edition 1. They are drawn as that version drew them, and stay so until a complete look is applied or the design is reset.
- New posters are of edition 2.
- A preset names the edition it was made in. All four parts together bring it along. With fewer the poster keeps its own, and settings that the two editions disagree about are written down.
- In the code, `first` on a control is its usual value in edition 1, `before` on a layout is its old arrangement, and `edition` in `Studio` and `Plan` tells artworks and layouts which one to follow. `src/doc/first.ts` holds what version 2.0 gave to a new poster.

`tests/unit/kept-posters.test.ts` holds posters and presets of version 2.0 to what that version drew.

An app of version 2.0 opens a document of edition 2, leaves the unknown fields behind, and draws it its own way. It keeps the name of an artwork that it does not have, and draws Barcode in its place.

## Older versions

`readDoc` takes a document from its version to the next one, step by step, until it is current. Version 1 is what v1.1 of the app knew: a layout, a color reading, a ratio, a background, a title and a count. A document from a newer version is refused with a request to reload the page.

To change the format: raise `DOC_VERSION`, add a step to `MIGRATIONS`, and keep a file of the old version as a test.
