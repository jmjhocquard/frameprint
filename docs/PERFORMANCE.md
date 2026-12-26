# Performance

Measured on 2026-12-26 with the production build of version 2.1.0, in a window of 1440 × 900 pixels, with Chromium and Firefox as they come with Playwright 1.66 (without a screen, on Linux under WSL2).

**The computer was overloaded with other work, so these times are long, and they vary a lot.** The figures for Firefox were taken when it was busiest. An idle computer is faster.

## Reading a film

From choosing the file until the poster is finished, 240 moments, in Chromium. The median of three imports, and the range:

| Film                     | Size of the picture | Length  | Chromium              |
| ------------------------ | ------------------- | ------- | --------------------- |
| Big Buck Bunny           | 640 × 360           | 9:56    | 12.1 s (9.5 to 17.2)  |
| Tears of Steel           | 1280 × 534          | 12:14   | 11.8 s (8.4 to 14.3)  |
| Sintel, trailer          | 1920 × 1080         | 0:52    | 11.6 s (10.4 to 38.0) |
| Big Buck Bunny, 12 times | 640 × 360           | 1:59:17 | 2.8 s                 |

The last line is a single import. The length of a film hardly matters: where samples are more than four seconds apart, the nearest key frame may be used, which saves decoding everything before it.

In Firefox, the trailer of Sintel took 31 to 77 seconds, and Tears of Steel 35 to 104. That says more about the computer than about Firefox: version 2.0.0, measured in turn with it, took 32 to 66 and 25 to 107 seconds. When the computer was less busy, 2.0.0 had read the same films in 18 and 11 seconds.

### Compared with 2.0.0

Both versions read films and write files with the same code.

Measured in turn, sometimes one was faster and sometimes the other; for Tears of Steel in Firefox, it was mostly 2.0.0. The processor time of the whole browser, over all cores, depends less on other work and was alike: 25 to 43 seconds for Tears of Steel in 2.1 and 18 to 44 in 2.0.0, and for the trailer of Sintel 38 to 62 and 39 to 65.

During an import, the page of 2.1 spends about twice as long on layout in Chromium, half a second more in all, probably for the contact sheet that fills meanwhile.

## Opening the app

A first visit from the same computer, without the time of a network, until the app can be used: 3.6 seconds in Chromium and 2.4 in Firefox, the median of five. Version 2.0.0 took 7.0 and 2.8 seconds in turn with it.

## Designing

A change of look took 11 to 73 ms in Chromium and 27 to 206 ms in Firefox until the new poster was in the page. Nothing is decoded again.

## Saving

The look Three Acts, with three photographs read again from Tears of Steel, on an A1 sheet:

| File          | Pixels      | Chromium              | Firefox              |
| ------------- | ----------- | --------------------- | -------------------- |
| PNG, 300 dpi  | 7016 × 9933 | 10.5 to 17.7 s, 29 MB | 9.5 to 25.7 s, 29 MB |
| JPEG, 300 dpi | 7016 × 9933 | 1.1 to 2.5 s, 4.5 MB  | 1.7 s, 6.5 MB        |
| PDF           | shapes      | 0.2 s, 0.5 MB         | 0.7 s, 0.6 MB        |
| SVG           | shapes      | 0.2 s, 0.6 MB         | 0.5 s, 0.8 MB        |

Version 2.0.0 took 7.0 to 17.9 seconds for its PNG in Chromium and 6.2 to 21.3 in Firefox, but its poster is not quite the same: the look chooses other pictures now, and the file is a tenth larger. One poster saved as a project by 2.0.0 and exported by both, without the video, took 5.9 seconds in 2.1 and 5.8 in 2.0.0 in Firefox, the median of four, and the files had the same size.

A PNG at 600 dpi, 14,031 × 19,866 pixels, was only measured with 2.0.0, which writes files with the same code: 32 seconds and 74 MB in Chromium.

A JPEG at 600 dpi is larger than a browser's canvas, and the app says so. The PNG files were unpacked and their checksums compared; the PDF files were checked with qpdf.

## How it stays fast

- Films are decoded and measured in a worker, so the page can be used meanwhile.
- Choosing other frames, colors or looks only selects from what was read.
- Fonts are loaded when a poster or the font list first shows them.
- Small pictures of looks and artworks are drawn when they come into view and nothing else is going on.
- PNG files are written in strips, so a large sheet needs no large canvas.
