# Changelog

## 2.2.0

Choosing a frame and its color comes first.

- The marked frame stands beside the film, or right above it: its picture, its time and its colors in one place. Where it takes room from the poster, a press on the picture makes it small or large.
- A color of the frame goes to the paper, the palette or the title with one press, or to a text or shape that is selected.
- Buttons go from frame to frame, for fingers too. On a phone the film runs under a mark that stays in the middle.
- The properties show beside the poster only while something is selected. What was in that column about the marked frame is in a window beside its time.
- The Film panel folds once a film is chosen, and a project that is opened begins without a panel. On a phone, a panel takes the place of the film and leads back to it.
- The arrow keys go on from the frame that is shown. They could begin at another one while none had been marked.
- In a window that is low but wide, the film has its place beside the poster.
- Ctrl+Z works after a press that switched its own button off.
- In high contrast, the mark on the film and the edges of buttons can be seen.

## 2.1.0

A new workspace, more to make posters from, and three films to try. Projects of version 2.0.0 open as they were: their posters look the same, and nothing in them changes until you do.

### The workspace

- The room around the poster is a neutral gray, so that it does not tint what you judge. A dark room is in the menu.
- Seven panels instead of nine, in the order of the work: Film, Looks, Artwork, Color, Text, Sheet, Layers. All of them fit on a phone.
- The poster has more room. Panels, properties and film strip can be resized, and the arrangement is remembered.
- What is selected shows its properties beside the poster; otherwise the marked frame does, with its colors and its place. On phones and small windows, a tap on an element opens its properties, and Done goes back to the panel before.
- The window for a color lies over the panel, so the poster stays in view.
- On a phone, the panel can be dragged to any height, and lists leave the poster in view.
- A finger that scrolls a panel no longer changes a setting or the marked frame on its way: only the bar of a slider moves it.
- Messages stand below the poster instead of on it.
- The choices for an export stay in place while the preview is drawn, so a quick click no longer misses.
- A new sign, new icons and a new typeface for the interface, Special Gothic.

### Films

- _Sintel_, _Big Buck Bunny_ and _Tears of Steel_ of the Blender Foundation can be opened without a video.
- While a film is read, its frames fill a contact sheet. The poster can be exported once all of them are there.
- New posters leave out dark frames, even tones, repeats and end credits. Each rule can be turned off.
- A frame that you ask for yourself shows on the poster, and moves no other picture. The film strip says whether a frame is in the poster, gives only its colors, or is not in it.

### Artworks and looks

- Six new artworks: Dissolve, Shot list, Film strip, Coil, Slant and Running time. Others were redrawn where two of them said the same.
- Artworks with one picture choose a better one, and offer six to pick from.
- Six new looks, 22 in all. Looks can be searched, sorted by kind and starred. Resting on one shows it on the poster, and Before compares. The one in use is marked, also after it was changed.
- The layouts Centered, Halves, Column and Label were reworked. Posters of 2.0.0 keep the older ones.

### Color, type and layers

- A color shows where in the film it is. Colors can be added from the marked frame, and removed.
- The color panel says when an artwork does not use the palette.
- A font shows on the poster before it is chosen.
- Credits are set larger than the measurements of the film.
- Layers are sorted by dragging or with the arrow keys. Texts that are not written yet have a place of their own.
- The menu of the poster has icons and shortcut keys.

### Good to know

- Version 2.0.0 opens projects of 2.1, but draws the six new artworks as Barcode, arranges some layouts in its older way, and may pick other frames.

## 2.0.0

Frameprint is now a studio: every part of a poster can be designed, and projects are kept.

### Reading a film

- Frames are decoded directly in the background and carry their own times. The app says how sure it is of them.
- A film is read once, up to 240 moments. Another number of frames, or another way to choose them, shows at once.
- Scenes, fades, dark frames and repeats are found.
- Five ways to choose frames: evenly, by scene, by change, by color or by hand. In and out points, a film strip to work on, and a closer look at any place, up to 600 moments.
- Films that name no color matrix have the same colors in every browser, and the ones that players show.

### Artwork and color

- 33 artworks instead of ten, each with settings. Rows is now Barcode with its stripes across, Pictures is Contact sheet, and Grid is Color field.
- Sixteen looks, and your own, which can be shared as files.
- Seven colors of a frame instead of three.
- A palette of 2 to 16 colors that can be locked, merged, sorted, adjusted and replaced, and exported as CSS, JSON, GPL or ASE.

### Type and layout

- 89 open font families with 18 pairings, and fonts of your own. Text is set with HarfBuzz, and every file has the same letters as the screen. Only letters that no bundled font has can differ, in an SVG on another device.
- Fields for title, director, year, credits and more, and free texts of your own.
- Nine layouts. Every element can be moved, resized, turned, aligned, layered, locked and hidden, by pointer or keyboard.
- 18 sheet sizes and your own, in millimeters, inches or pixels.

### Projects and files

- Projects save themselves in the browser, and can be saved as files. Another film begins a project of its own.
- New: PDF with bleed and crop marks, JPEG and WebP. PNG goes up to 20,000 pixels a side. Presets for exports.
- SVG files need no fonts, except for letters that no bundled font has: all others are outlines.

### Also changed

- The default sheet is 50 × 70 cm at 300 dpi.
- The content security policy allows compiling WebAssembly from the same site, for the typesetter. Requests to other sites stay blocked.
- Version 1 kept nothing, so there is nothing to move over.
- Safari itself has still not been tested, only WebKit for Linux.

## 1.1.0

A new engine, ten poster layouts and a new workspace.

### Posters

- Seven new layouts: Strata, Horizon, Scenes, Squares, Rings, Pictures and Palette join Barcode, Rows and Grid. Grid now runs to three edges without gutters.
- A third reading, Vivid, next to Average and Dominant.
- Papers tinted by the film, light and dark.
- One typeface for posters and interface, Archivo. Titles take the largest size that fits, break only between words and align with the artwork by eye.
- A second PNG size of 6000 px, for print. Both are marked as 300 dpi.

### Reading a film

- Every pixel is measured at full resolution up to 1920 px. Version 1.0 shrank frames to 160 px first, which moved averages by up to 3 levels and single colors by more.
- Main colors are clustered in OKLab.
- Black bars are found and left out; a switch keeps them.
- Each sample is the exact frame at its time, also in files with a variable frame rate, with a picture that starts late, or without an index, as browsers record them.
- Recordings that don't give their length are read to the end, and that length is right.
- Transparent video is read on black. Earlier frames used to show through.
- A browser that can't draw a video says so. WebKit used to print it black.

### Workspace

- A film strip to move through the video, a large inspected frame with its main colors, and three readings side by side with their values.
- Hover previews a frame, a click keeps it.
- Undo and redo, including closing a video. Reset no longer closes it.
- The poster alone in the window, and at full size.
- Layouts of their own for phones, upright tablets and short windows.
- The page stays usable while a film or the demo is sampled.
- Steps, undo, errors and finished jobs are announced to screen readers.

### Also changed

- The content security policy now has `img-src 'self' data:`. The sampled pictures are data URLs that the page writes itself. Requests to other sites stay blocked.
- PNG files carry their size in the name, such as `night-ferry-4x3-3000px.png`.
- The small print counts samples, not frames: a very short clip has fewer frames than samples.
- The defaults are Strata and Vivid.
- Tested in Chromium, Firefox and WebKit for Linux. Safari itself has not been tested.

## 1.0.0

First release: barcode, rows and grid posters from local video, exported as SVG or PNG.
