# Frameprint

**Turn motion into color.** Frameprint samples frames across a video and sets their colors as a poster you can export as SVG or PNG. Everything runs in your browser.

[Open Frameprint](https://jmjhocquard.github.io/frameprint/)

![Frameprint on a desktop: a vertical color barcode poster titled Low Light Ferry on a gray stage, with a frame reader below it and a settings panel on the right](docs/screenshots/desktop.png)

<img src="docs/screenshots/mobile.png" width="300" alt="Frameprint on a phone: the poster, the frame reader and the first settings in a single column">

The app opens on a built-in demo. It is a synthetic color sequence drawn by the code, not a film, and its posters say so.

## Features

- Import a video with the file picker or by dropping it on the stage.
- Sample 24 to 120 evenly spaced frames, with progress and a cancel button. Canceling keeps your previous poster.
- Arrange the colors as a vertical barcode, a horizontal barcode or a palette grid.
- Color each frame by its average or by its dominant color.
- Edit the title, aspect ratio (2:3, 3:4, 1:1, 4:3 or 16:9), sample count and background.
- Read any frame: point at the poster, or move along the strip with a finger or the arrow keys, to see the sampled picture, its time and its hex value.
- Export an SVG with embedded fonts, or a PNG that measures 3000 px on its longest side.

## How colors are measured

Each sample is taken from the middle of an equal slice of the running time. The frame is drawn to a canvas buffer 160 px on its longest side, and every pixel of that buffer is read once.

- **Average** converts the pixels to linear light, takes their mean and converts it back to sRGB. Half black and half white gives `#bcbcbc`, as blurred light would.
- **Dominant** sorts the pixels into a histogram with 16 levels per channel (4,096 bins). Every bin at least as full as its neighbors is a candidate. The candidate whose 3×3×3 neighborhood holds the most pixels wins, and the result is the mean of those pixels. Counting the neighborhood keeps a color from losing because it falls across a bin boundary. Ties go to the fuller bin, then to the lower bin index.

The same pixels always give the same colors. The code is in [`src/core/color.ts`](src/core/color.ts).

## Privacy

Your video is never uploaded. The browser opens it through a temporary local URL, which is released when sampling ends, fails or is canceled. There is no account, analytics or storage, and the published page has a content security policy that blocks requests to other sites.

The file name fills in the poster title, so check the title before you share an export.

## Limitations

- **Codecs depend on your browser.** H.264 MP4 and VP8 or VP9 WebM are the safest choices. HEVC, ProRes, MPEG-4 Part 2 and most MKV files often fail, and Frameprint tells you when the picture can't be decoded.
- **Long videos take longer.** Every sample is a seek, and seeking is slow in large files with few keyframes. A seek that takes more than 10 seconds stops the job with an error. Videos over six hours are refused.
- **Sampling is not a full decode.** At most 120 frames are read, so short shots can fall between samples.
- **Color conversion belongs to the browser.** In Chromium, saturated test colors came back up to 8 levels (out of 255) away from their source values. HDR video is reduced to whatever the browser draws to an sRGB canvas.
- **Black bars count as picture.** In a letterboxed video they darken the average and can win the dominant color.
- **Some editors ignore fonts embedded in SVG files.** Text then falls back to Georgia and Courier New. Use the PNG if the lettering matters.
- Automated tests run in Chromium only. Firefox and Safari have not been tested.

## Development

You need Node.js 24 or later and [pnpm](https://pnpm.io) 11.

```sh
pnpm install
pnpm exec playwright install chromium   # once, for the end-to-end tests
pnpm dev                                # http://localhost:4331/frameprint/
```

| Script                      | What it does                                          |
| --------------------------- | ----------------------------------------------------- |
| `pnpm dev`                  | Starts the development server                         |
| `pnpm build`                | Type-checks and builds to `dist/`                     |
| `pnpm preview`              | Serves the build under `/frameprint/`                 |
| `pnpm lint` / `pnpm format` | Checks or fixes style with Biome                      |
| `pnpm typecheck`            | Runs TypeScript                                       |
| `pnpm test`                 | Runs the unit tests                                   |
| `pnpm test:e2e`             | Runs the Playwright tests against the last build      |
| `pnpm check`                | Runs all of the checks above, in order                |
| `pnpm screenshots`          | Retakes the README screenshots from a running preview |
| `pnpm fixtures`             | Rebuilds the test clips (needs FFmpeg)                |

## Architecture

```
src/core/      No React
  sampling.ts  Sample times, limits and time formatting
  color.ts     Average and dominant color
  video.ts     Opens, seeks and reads a local video; typed errors, timeouts, cleanup
  demo.ts      Draws the synthetic demo frames
  film.ts      Turns frame pixels into measured frames
  compose.ts   Lays out a poster as a Scene: rectangles and text in output pixels
  svg.ts       Scene to SVG
  export.ts    Fonts, scene to PNG, downloads
src/state/     The current film and at most one sampling job
src/ui/        Poster, frame reader and settings (Base UI with custom CSS)
```

`composePoster` is a pure function, and the preview, the SVG and the PNG all draw the `Scene` it returns. The end-to-end tests compare every stripe in the PNG with the SVG.

Pushes to `main` run every check, then deploy to GitHub Pages.

## Credits

- Interface built with [React](https://react.dev) and [Base UI](https://base-ui.com).
- Type set in [Newsreader](https://github.com/productiontype/Newsreader) by Production Type and [IBM Plex Mono](https://github.com/IBM/plex), both under the SIL Open Font License. `src/assets/fonts/newsreader-display.woff2` is a Latin subset of Newsreader fixed at its 72 pt display size.
- OKLab conversion in the demo follows [Björn Ottosson](https://bottosson.github.io/posts/oklab/).
- The demo sequence and the test clips are original and generated by code in this repository.

Frameprint is released under the [MIT License](LICENSE).
