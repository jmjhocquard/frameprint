# Changelog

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
