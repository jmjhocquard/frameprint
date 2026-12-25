# Architecture (v2, in development)

Status on 2026-12-25: the engine (`src/engine`), the selection (`src/core/scan.ts`, `selection.ts`), the poster document (`src/doc`), the typesetter with its fonts (`src/type`), the renderer (`src/poster`) and the writers for files (`src/export`) exist. The interface is still that of v1.1; it reads films through the new engine, but does not use the new renderer or writers yet. A store with undo, the storage of projects and the new studio (`src/state`, `src/editor`, `src/app`) are written, but have not run in a browser yet. The app starts the studio only with `?studio` in the address. Points marked "gate" have to be proven by a test before anything is built on them.

## The path of a film

    File ─► engine (worker) ─► Scan ─► selection ─► compose ─► Scene ─► preview, SVG, PNG/JPEG/WebP, PDF
                                 │                     ▲
                                 └── stored locally    └── PosterDoc (what the user designs)

Pure modules live in `src/core` and know nothing of React or the DOM. State lives in `src/state`, interface in `src/app`.

## Engine

- The container is read with Mediabunny (MPL-2.0, loaded with the first import). Its packet timestamps are the reference: the frame on screen at time `t` is the one with the latest timestamp not after `t`.
- Frames are decoded with WebCodecs in a worker, where they are also measured and shrunk. Every decoded frame carries its timestamp.
- If the browser cannot decode the codec that way, a `<video>` element is sent to the middle of the wanted frame. The `mediaTime` it presents is compared with the time from the container, in both directions: v1.1 refused later frames only.
- Firefox and WebKit answer with the time that was asked for instead of the time of the frame. That proves nothing, so there, and without a readable container, the film counts as unverified. The interface is to say which applied: exact, checked or unverified.
- A video that names no color matrix is read as BT.601 up to 576 lines and below 1280 pixels in width, and as BT.709 above, as common players do.
- Gate: whichever decoder is used has to match FFmpeg on numbered clips and on real films, in Chromium, Firefox and WebKit. A browser that says it supports a codec has not proven it. `tests/accuracy/run.mjs` makes the comparison by colors, on 72 moments of a film.
- The gate is passed for decoding in a worker. The numbered clips give all 120 frames in order in Chromium, Firefox and WebKit for Linux. In Big Buck Bunny and Tears of Steel, four moments of the scrolling credits looked more like a neighboring frame by their colors. `tests/accuracy/detail.mjs` compares edges and textures instead, and finds the right frame in all of them, in the three engines. The `<video>` element of WebKit for Linux is not that good: its H.264 frames can be up to two away, and the interface does not claim more.

## Scan and selection

- An import makes one scan: up to 240 moments by default, never more than the film has frames. Moments near a chosen place can be read later, up to 600 in all; an even selection weighs moments by the time they stand for, so these do not crowd out the rest. Each has its true time, a small picture, its colors, a 16 by 9 color grid, light and flags (dark, flat, fade, near-duplicate).
- Sampling modes (even, scenes, change, color, manual), the count, in and out points, exclusions, replacements and order only select from the scan. They need no decoding, so they are immediate and can be previewed.
- If samples are more than four seconds apart, a key frame near the moment may stand in for it. The true time is stored either way.
- Large pictures are read again from the file at full size when a composition needs them; without the file the small picture is used, and the interface says so.

## Poster document

`PosterDoc` is plain, versioned JSON: composition and its parameters, format, layout scheme, palette, paper, and a list of elements with stable ids.

- Places and sizes are stored relative to the sheet, so a change of format keeps them. An element is placed by the layout scheme until it is moved by hand; from then on its own box counts. The scheme keeps its room free, so nothing else moves. Either can be reset.
- The scan is not part of the document and not of the undo history. Editor state (selection, zoom, panels) is in neither.
- Files that are opened are validated field by field, with limits on sizes and counts, and older versions are migrated.

## Scene

`compose(doc, scan, type)` returns a `Scene`: layers with an id, a box, a rotation and an opacity, each holding rectangles, paths, pictures and, as a last resort, live text. Every output draws this one structure. The preview stays an SVG in the page, written by the same function as the SVG export; handles and guides are drawn above it and are never part of the scene.

PNG files are encoded by the app in strips, so the size of a canvas does not limit them. PDF files are written by the app too: shapes and letters stay shapes, photographs keep their JPEG data, colors are plain RGB. They are not made for certified prepress. JPEG and WebP come from the browser and need one canvas for the whole picture.

## Type

- HarfBuzz (MIT) shapes text and returns outlines, with any variable axis applied. Preview and all exports therefore share the same geometry, and exports need no fonts.
- Letters that the chosen font lacks come from a bundled fallback, then from the fonts of the system. Those cannot be outlined: they stay live text, and are placed in a PDF as a picture. The interface says so.
- Bundled fonts are WOFF2 files on the same origin, loaded when they are used. Only fonts whose license allows redistribution are bundled. A font that reserves its name is not modified.
- The app unpacks its own WOFF2 files, which are packed without table transforms (`scripts/build-fonts.py`, which also holds the source and checksum of every font).
- Gate: production build in three engines. So far the typesetter has run in Node and in a production build in Chromium, not yet in Firefox or WebKit. WebAssembly needs `'wasm-unsafe-eval'` in the content security policy; nothing else in it is relaxed for this.

## Files on the device

Projects, scans, own presets and imported fonts are kept in IndexedDB. Films are not. What was read of a film is stored under a key made from its moments, so a stored film never changes: undo, another tab or another project cannot write over it, and it goes with the last project that uses it.

A project is saved shortly after every change, and at once when the page is hidden or closed. If it could not be kept, another project takes its place only after asking. Nothing is sent anywhere: the content security policy allows no other origin.
