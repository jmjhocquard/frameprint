# Performance

Measured on 2026-12-25 with the production build of version 2.0.0, in a window of 1440 × 900 pixels, with Chromium and Firefox as they come with Playwright 1.66 (without a screen, on Linux under WSL2). The computer was busy with other work, so an idle one is faster, and the times vary by a third or more.

## Reading a film

From choosing the file until the poster is finished, 240 moments, median of three imports:

| Film                     | Size of the picture | Length  | Chromium | Firefox |
| ------------------------ | ------------------- | ------- | -------- | ------- |
| Big Buck Bunny           | 640 × 360           | 9:56    | 6.0 s    | 15.3 s  |
| Tears of Steel           | 1280 × 534          | 12:14   | 10.7 s   | 11.1 s  |
| Sintel, trailer          | 1920 × 1080         | 0:52    | 10.9 s   | 18.2 s  |
| Caminandes: Gran Dillama | 1920 × 1080         | 2:26    | 12.4 s   | 17.7 s  |
| Big Buck Bunny, 12 times | 640 × 360           | 1:59:17 | 5.5 s    | 5.6 s   |

The last line is a single import. The length of a film hardly matters: where samples are more than four seconds apart, the nearest key frame may be used, which saves decoding everything before it. Short films in high resolution take the longest.

## Designing

A change of look takes 12 to 76 ms in Chromium and 16 to 87 ms in Firefox until the new poster is in the page. Nothing is decoded again.

## Saving

The look Three Acts, with three photographs read again from Tears of Steel, on an A1 sheet:

| File          | Pixels          | Chromium      | Firefox       |
| ------------- | --------------- | ------------- | ------------- |
| PNG, 300 dpi  | 7016 × 9933     | 8.4 s, 27 MB  | 6.5 s, 26 MB  |
| PNG, 600 dpi  | 14,031 × 19,866 | 31.9 s, 74 MB | not measured  |
| JPEG, 300 dpi | 7016 × 9933     | 1.5 s, 4.4 MB | 1.8 s, 6.4 MB |
| PDF           | shapes          | 0.5 s, 0.5 MB | 0.6 s, 0.6 MB |
| SVG           | shapes          | 0.4 s, 0.7 MB | 0.5 s, 0.9 MB |

A JPEG at 600 dpi is larger than a browser's canvas, and the app says so. The PNG files were unpacked and their checksums compared; the PDF files were checked with qpdf.

## How it stays fast

- Films are decoded and measured in a worker, so the page can be used meanwhile.
- Choosing other frames, colors or looks only selects from what was read.
- Fonts are loaded when a poster or the font list first shows them.
- Small pictures of looks and artworks are drawn when they come into view and nothing else is going on.
- PNG files are written in strips, so a large sheet needs no large canvas.
