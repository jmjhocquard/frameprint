# Architecture (v2, in development)

Status: decided on 2026-12-25 and not built yet, except where it says "v1.1". Points marked "gate" have to be proven by a test before anything is built on them.

## The path of a film

    File ─► engine (worker) ─► Scan ─► selection ─► compose ─► Scene ─► preview, SVG, PNG/JPEG/WebP, PDF
                                 │                     ▲
                                 └── stored locally    └── PosterDoc (what the user designs)

Pure modules live in `src/core` and know nothing of React or the DOM. State lives in `src/state`, interface in `src/ui`.

## Engine

- The container is read with Mediabunny (MPL-2.0, loaded with the first import). Its packet timestamps are the reference: the frame on screen at time `t` is the one with the latest timestamp not after `t`.
- Frames are decoded with WebCodecs in a worker, where they are also measured and shrunk. Every decoded frame carries its timestamp.
- If the browser cannot decode the codec that way, a `<video>` element is sent to the middle of the wanted frame. The `mediaTime` it presents is compared with the packet table, in both directions: v1.1 refused later frames only.
- Without a readable packet table the `<video>` path still runs, and the film is marked as unverified. The interface says which of the three applied.
- Gate: whichever decoder is used has to match FFmpeg on numbered clips and on real films, in Chromium, Firefox and WebKit. A browser that says it supports a codec has not proven it.

## Scan and selection

- An import makes one scan: up to 240 moments by default, never more than the film has frames. Each has its true time, a small picture, its colors, a 16 by 9 color grid, light and flags (dark, flat, fade, near-duplicate).
- Sampling modes (even, scenes, change, color, manual), the count, in and out points, exclusions, replacements and order only select from the scan. They need no decoding, so they are immediate and can be previewed.
- Long films may use a key frame near each moment. The true time is stored either way.
- Large pictures are read again from the file at full size when a composition needs them; without the file the small picture is used, and the interface says so.

## Poster document

`PosterDoc` is plain, versioned JSON: composition and its parameters, format, layout scheme, palette, paper, and a list of elements with stable ids.

- Places and sizes are stored relative to the sheet, so a change of format keeps them. An element is placed by the layout scheme until it is moved by hand; from then on its own box counts. Either can be reset.
- The scan is not part of the document and not of the undo history. Editor state (selection, zoom, panels) is in neither.
- Files that are opened are validated field by field, with limits on sizes and counts, and older versions are migrated.

## Scene

`compose(doc, scan, type)` returns a `Scene`: layers with an id, a box, a rotation and an opacity, each holding rectangles, paths, pictures and, as a last resort, live text. Every output draws this one structure. The preview stays an SVG in the page, written by the same function as the SVG export; handles and guides are drawn above it and are never part of the scene.

## Type

- HarfBuzz (MIT) shapes text and returns outlines, with any variable axis applied. Preview and all exports therefore share the same geometry, and exports need no fonts.
- Letters that the chosen font lacks come from a bundled fallback, then from the fonts of the system. Those cannot be outlined: they stay live text, and are placed in a PDF as a picture. The interface says so.
- Bundled fonts are WOFF2 files on the same origin, loaded when they are used. Only fonts whose license allows redistribution are bundled. A font that reserves its name is not modified.
- Gate: production build in three engines. WebAssembly needs `'wasm-unsafe-eval'` in the content security policy; nothing else in it is relaxed for this.

## Files on the device

Projects, scans, own presets and imported fonts are kept in IndexedDB. Films are not. Nothing is sent anywhere: the content security policy allows no other origin.
