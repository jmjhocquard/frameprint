# Architecture

How Frameprint is put together, and why. Related pages: [color](COLOR.md), [the poster document](DOCUMENT.md), [fonts](FONTS.md), [browsers](BROWSERS.md), [performance](PERFORMANCE.md), [privacy and security](PRIVACY.md), [accessibility](ACCESSIBILITY.md), [release and rollback](RELEASE.md).

## The path of a film

    File ─► engine (worker) ─► Scan ─► selection ─► compose ─► Scene ─► preview, SVG, PNG/JPEG/WebP, PDF
                                 │                     ▲
                                 └── stored locally    └── PosterDoc (what the user designs)

| Folder       | Holds                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------ |
| `src/core`   | Color, black bars, scenes, selection: pure functions that know nothing of React or the page      |
| `src/engine` | Opens, decodes and measures a film, in a worker or with a `<video>` element                      |
| `src/doc`    | The poster document: its form, edits, formats, looks, and the reading of files                   |
| `src/type`   | The font library, and the typesetter on top of HarfBuzz                                          |
| `src/poster` | The 39 artworks and nine layouts, composed into a scene, and the SVG writer                      |
| `src/export` | PNG, JPEG, WebP, PDF and palette files                                                           |
| `src/state`  | The studio store with undo, projects in the browser's storage, fonts, exports                    |
| `src/editor` | Geometry of selecting, moving, turning and snapping; the ruler and the moments of the film strip |
| `src/app`    | The interface (React, Base UI and custom CSS in `src/styles`)                                    |
| `src/ui`     | Icons and small helpers of the interface                                                         |

## Engine

- The container is read with Mediabunny (MPL-2.0, loaded with the first import). Its packet timestamps are the reference: the frame on screen at time `t` is the one with the latest timestamp not after `t`.
- Frames are decoded with WebCodecs in a worker, where they are also measured and shrunk. Every decoded frame carries its timestamp.
- If the browser cannot decode the codec that way, a `<video>` element is sent to the middle of the wanted frame. The `mediaTime` it presents is compared with the time from the container, in both directions: v1.1 refused later frames only.
- Firefox and WebKit answer with the time that was asked for instead of the time of the frame. That proves nothing, so there, and without a readable container, the film counts as unverified. The interface says which applied: exact, checked or unverified.
- A video that names no color matrix is read as BT.601 up to 576 lines and below 1280 pixels in width, and as BT.709 above, as common players do.
- Whichever decoder is used has to match FFmpeg on numbered clips and on real films. A browser that says it supports a codec has not proven it. `tests/accuracy/run.mjs` makes the comparison by colors, on 72 moments of a film.
- Decoding in a worker does. The numbered clips give all 120 frames in order in Chromium, Firefox and WebKit for Linux. In Big Buck Bunny and Tears of Steel, four moments of the scrolling credits looked more like a neighboring frame by their colors. `tests/accuracy/detail.mjs` compares edges and textures instead, and finds the right frame in all of them, in the three engines. The `<video>` element of WebKit for Linux is not that good: its H.264 frames can be up to two away, and the interface does not claim more.

## Scan and selection

- An import makes one scan: up to 240 moments by default, never more than the film has frames. Moments near a chosen place can be read later, up to 600 in all; an even selection weighs moments by the time they stand for, so these do not crowd out the rest. Each has its true time, a small picture, its colors, a 16 by 9 color grid, light and flags (dark, flat, fade, near-duplicate).
- Sampling modes (even, scenes, change, color, manual), the count, in and out points, exclusions, replacements and order only select from the scan. They need no decoding, so they are immediate and can be previewed.
- A frame that is included or left out by hand replaces only its nearest neighbor, and artworks with few pictures show the included ones first. Posters of version 2.0.0 keep the older choice.
- If samples are more than four seconds apart, a key frame near the moment may stand in for it. The true time is stored either way.
- Large pictures are read again from the file at full size when a composition needs them; without the file the small picture is used, and the interface says so.

## Workspace

- The marked frame is one thing everywhere: `markedFrame` in the studio store. The film, the poster, the arrow keys and `FrameCard` (picture, time, colors, and what the poster gets of them) read and set the same one.
- `App.tsx` decides where the film stands, by the window: below the stage (`dock`), on a phone below or beside the poster (`phone`, `side`), or in its panel where there is no room for either (`panel`). `FrameCard` and the film always go together. Where the card stands above the film it takes height from the poster, so there it has a short form (`isFrameLarge`; until someone chooses, the height of the window decides).
- On a phone the film scrolls under a mark that stays in the middle. A scroll marks the nearest frame, and a frame that is marked elsewhere scrolls the film; `Strip` in `Timeline.tsx` remembers which of the two came first, so that they do not answer each other.
- The properties of a selection lie over the edge of the stage from 1280 pixels up, and in the Layers panel below that. The stage only makes room if they would cover the poster.

## Poster document

`PosterDoc` is plain, versioned JSON: composition and its parameters, format, layout scheme, palette, paper, and a list of elements with stable ids.

- Places and sizes are stored relative to the sheet, so a change of format keeps them. An element is placed by the layout scheme until it is moved by hand; from then on its own box counts. The scheme keeps its room free, so nothing else moves. Either can be reset.
- A document names its edition. A new one gets the defaults of the current version, and one from version 2.0.0, which names none, keeps those it was made with. 58 posters of that version are held to what it drew by `tests/unit/kept-posters.test.ts`.
- The scan is not part of the document and not of the undo history. Editor state (selection, zoom, panels) is in neither. A look or a font that is only being tried is drawn from a second document on the stage, so trying leaves no trace.
- Files that are opened are validated field by field, with limits on sizes and counts, and older versions are migrated.

## Scene

`compose(doc, scan, type)` returns a `Scene`: layers with an id, a box, a rotation and an opacity, each holding rectangles, paths, pictures and, as a last resort, live text. Every output draws this one structure. The preview stays an SVG in the page, written by the same function as the SVG export; handles and guides are drawn above it and are never part of the scene.

PNG files are encoded by the app in strips, so the size of a canvas does not limit them. PDF files are written by the app too: shapes and letters stay shapes, photographs keep their JPEG data, colors are plain RGB. They are not made for certified prepress. JPEG and WebP come from the browser and need one canvas for the whole picture.

## Type

- HarfBuzz (MIT) shapes text and returns outlines, with any variable axis applied. Preview and all exports therefore share the same geometry, and exports need no fonts.
- Letters that the chosen font lacks come from a bundled fallback, then from the fonts of the system. Those cannot be outlined: they stay live text, and are placed in a PDF as a picture. The export dialog says so for SVG.
- Bundled fonts are WOFF2 files on the same origin, loaded when they are used. Only fonts whose license allows redistribution are bundled. A font that reserves its name is not modified.
- The app unpacks its own WOFF2 files, which are packed without table transforms (`scripts/build-fonts.py`, which also holds the source and checksum of every font).
- The browser tests set type with the production build in Chromium, Firefox and WebKit for Linux. WebAssembly needs `'wasm-unsafe-eval'` in the content security policy; nothing else in it is relaxed for this.

## Files on the device

Projects, scans, own presets and imported fonts are kept in IndexedDB. Films are not. What was read of a film is stored under a key made from its moments, so a stored film never changes: undo, another tab or another project cannot write over it, and it goes with the last project that uses it.

A project is saved shortly after every change, and at once when the page is hidden or closed. If it could not be kept, opening or starting another project asks first. Importing a film does not, but undo brings the poster back. Nothing is sent anywhere: the content security policy allows no other origin.
