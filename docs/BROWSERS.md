# Browsers

What has been tested, and how the browsers differ. The automated tests run the production build in Chromium, Firefox and WebKit for Linux, in the versions that come with Playwright 1.66.

| What                             | Chromium | Firefox | WebKit for Linux                                    |
| -------------------------------- | -------- | ------- | --------------------------------------------------- |
| Importing, designing, projects   | passes   | passes  | passes                                              |
| Frames of VP9 in WebM            | exact    | exact   | exact                                               |
| Frames of H.264 in MP4           | exact    | exact   | up to two frames off, and marked as not checked     |
| Films whose picture starts late  | passes   | passes  | not tested: it draws nothing before the first frame |
| PNG, JPEG, SVG and PDF           | passes   | passes  | passes                                              |
| WebP                             | passes   | passes  | cannot be written; the app says so                  |
| Copying colors                   | passes   | not run | not run                                             |
| Phone layout and touch, emulated | passes   | not run | not run                                             |

"Not run" means that these tests exist for Chromium only, not that something fails. The phone tests use a small screen and touch.

**Safari and real phones have not been tested.** Safari shares its engine with WebKit for Linux, but not its video decoders, so neither good nor bad results carry over with certainty.

## Films

- A film opens if your browser can decode it. H.264 in MP4 and VP9 in WebM work in most, and are what the tests use. VP8 and AV1 are read if the browser can, but have not been tested. HEVC and ProRes often do not, and Frameprint then says that the picture cannot be decoded.
- The Film panel shows, under File details, how the frames of a film were found: by the times in the file (exact), by a video player whose answers agree with the file (checked), or by one that gives no reliable answer (not checked), which is always in view.
- Video that does not name its color matrix is read the way common players do, alike in all browsers. See [color](COLOR.md).
- Recordings made in a browser often have no length and no index. They are read to the end first, and then like any other film.

## Large files

- PNG files are written in strips, so they can be as large as a sheet can be: 20,000 pixels a side.
- JPEG and WebP need one canvas for the whole picture. Where that is too large, the app says so and offers PNG or PDF instead.

## Differences worth knowing

- Browsers can change the name of a saved file, for example by replacing characters that the system does not allow.
- Firefox prints a remark about scroll-linked positioning in its console when a list is open while the panel behind it scrolls. It has no effect.
