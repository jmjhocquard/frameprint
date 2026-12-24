# Frameprint

**Turn motion into color.** Frameprint samples frames across a video, measures their colors and composes them into a poster you can print. Everything runs in your browser; the video never leaves your device.

[Open Frameprint](https://jmjhocquard.github.io/frameprint/)

![Frameprint on a desktop: a film strip down the left side, a poster of flowing color layers titled Low Light Ferry in the middle, and the layouts, colors and settings on the right](docs/screenshots/desktop.png)

The app opens on a built-in demo. It is a synthetic color sequence drawn by the code, not a film, and its posters say so.

## Ten ways to see a film

![Eight posters made with Frameprint from four open films](docs/artwork/gallery.png)

<sub>From left to right, top row: _Caminandes: Gran Dillama_ as Horizon, _Tears of Steel_ as Strata, _Big Buck Bunny_ as Scenes, _Sintel_ (trailer) as Rings. Bottom row: _Big Buck Bunny_ as Grid, _Sintel_ as Squares, _Caminandes_ as Barcode, _Tears of Steel_ as Pictures. See [the credits](#credits) for the films and their licenses.</sub>

| Layout       | What it draws                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------- |
| **Strata**   | The film's eight main colors as layers over time, dark below light, as thick as their smoothed share    |
| **Barcode**  | One vertical stripe per frame                                                                           |
| **Horizon**  | Each frame blurred sideways into one column, so skies stay above seas                                   |
| **Scenes**   | Up to nine passages that look alike, as wide as they are long, divided by the area of their main colors |
| **Squares**  | Up to four main colors of every frame, nested, true to area                                             |
| **Rings**    | One ring per frame, from the first at the center to the last at the rim                                 |
| **Pictures** | A contact sheet of the sampled frames                                                                   |
| **Palette**  | The film's main colors with their hex values and shares, over a strip of the whole film                 |
| **Rows**     | One horizontal stripe per frame                                                                         |
| **Grid**     | One block of color per frame, edge to edge                                                              |

The small print on every poster says what was measured: the running time, the number of samples, the distance between them and how the colors were chosen.

## Features

- Import a video with the file picker or by dropping it anywhere. The poster fills in while the film is read, and Cancel brings the previous one back.
- Sample 24 to 120 evenly spaced frames. Black bars are found and left out, unless you want to keep them.
- Point at the poster or the film strip to inspect any frame: its picture, its time, its main colors, and its average, dominant and most vivid color, each ready to copy.
- Print Barcode, Rings, Rows and Grid in any of those three readings.
- Choose the format (2:3, 3:4, 1:1, 4:3 or 16:9) and the paper: stock, white, charcoal, any color, or a light or dark tint mixed from the film itself.
- Give the poster the whole window, or view it at full size.
- Undo and redo everything, including closing a video.
- Export an SVG with embedded fonts, a PNG of 3000 px on its longest side, or one of 6000 px for print. PNG files are marked as 300 dpi, so the large one is placed at 51 cm.

| Keys                    | What they do                              |
| ----------------------- | ----------------------------------------- |
| Arrow keys, Home, End   | Move through the frames                   |
| Page Up, Page Down      | Move by ten frames                        |
| Ctrl/⌘ + Z, + Shift + Z | Undo, redo                                |
| Ctrl/⌘ + .              | Show only the poster; Esc brings all back |

<img src="docs/screenshots/mobile.png" width="300" alt="Frameprint on a phone: the poster, the film strip below it, the layouts in a row to swipe through, and four tools within reach of the thumb">

## How colors are measured

Each sample is taken from the middle of an equal slice of the picture's running time. Every pixel of the frame is read, at full resolution up to 1920 px on the longest side. Transparent video is read on black.

- **Average** converts the pixels to linear light, takes their mean and converts it back to sRGB. Half black and half white gives `#bcbcbc`, as blurred light would.
- **Dominant** sorts the pixels into a histogram with 16 levels per channel. The fullest neighborhood of 3×3×3 bins wins, and the result is the mean of its pixels. Counting neighborhoods keeps a color from losing because it falls across the edge of a bin.
- **Main colors** come from k-means clustering in OKLab, where equal distances look about equally different. Its starting points are fixed, so the same frame always gives the same colors.
- **Vivid** is the main color with the best balance of colorfulness and area. Specks below half a percent of the frame, such as a channel logo, don't count.

The same pixels always give the same colors. The code is in [`src/core/color.ts`](src/core/color.ts).

## Privacy

Your video is never uploaded. The browser opens it through a temporary local URL, which is released when sampling ends, fails or is canceled. There is no account, analytics or storage, and the published page has a content security policy that blocks requests to other sites.

The file name fills in the poster title, so check the title before you share an export. The Pictures layout contains small pictures of your video; the others contain only colors.

## Limitations

- **Codecs depend on your browser.** H.264 MP4 and VP8 or VP9 WebM are the safest choices. HEVC, ProRes, MPEG-4 Part 2 and most MKV files often fail, and Frameprint tells you when the picture can't be decoded.
- **Long videos take longer.** Every sample is a seek, and seeking is slow in large files with few keyframes. A seek that takes more than 10 seconds stops the job with an error. Videos over six hours are refused.
- **Sampling is not a full decode.** At most 120 frames are read, so short shots can fall between samples. Strata and Scenes also smooth over changes too short to see on paper.
- **Color conversion belongs to the browser.** In Chromium, saturated test colors came back up to 8 levels (out of 255) away from their source values. Films that don't say which color matrix they use can differ between browsers: the averages of _Tears of Steel_ do by 1 to 4 levels. HDR video is reduced to whatever the browser draws to an sRGB canvas.
- **Sound can outlast the picture.** Frameprint samples until the end of the file, so the last frame then repeats. Where the picture starts after the sound, sampling starts with the picture. In Firefox, a WebM film whose picture starts late with no sound before it also repeats its last frame at the end.
- **Recordings made in a browser** are often WebM files without a length or an index, and browsers then guess or show the wrong frame. Frameprint adds both in memory. If a browser still shows a later frame than the one asked for, the import stops with an error.
- **Hidden tabs are less certain.** Browsers don't say which frame they show in a tab you can't see, so keep the tab open while a film is read.
- **Pictures are small copies.** They are kept at about 510 to 1140 px, the fewer the larger, and a sheet of 6000 px enlarges some of them.
- **Titles in other scripts**, and in Vietnamese, use a font from your device. The PNG keeps their look; an SVG may show another font elsewhere.
- **Some editors ignore fonts embedded in SVG files.** Text then falls back to Arial, squeezed to the width it should have. Use the PNG if the lettering matters.
- Exports are sRGB. Convert them if your printer asks for CMYK.
- **Safari has not been tested.** The automated tests run in Chromium, Firefox and WebKit for Linux, which shares its engine with Safari but not its video decoders. In that build, H.264 films are read up to two frames off, a film whose picture starts late is refused or gets black at the start, and larger files sometimes fail to open. WebM is read exactly.

## Development

You need Node.js 24 or later and [pnpm](https://pnpm.io) 11.

```sh
pnpm install
pnpm exec playwright install chromium firefox   # once, for the end-to-end tests
pnpm dev                                        # http://localhost:4331/frameprint/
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
| `pnpm fixtures [names]`     | Rebuilds all or some of the test clips (needs FFmpeg) |

To test in WebKit too, install it with `pnpm exec playwright install --with-deps webkit` and set `WEBKIT=1`.

## Architecture

```
src/core/      No React
  sampling.ts  Sample times, limits and time formatting
  video.ts     Opens, seeks and reads a local video; typed errors, timeouts, cleanup
  webm.ts      Adds the missing index and length to WebM files that were recorded live
  bars.ts      Finds black bars around the picture
  color.ts     Average, dominant, main and vivid colors
  film.ts      A sampled frame, and the frames of the demo
  demo.ts      Draws the synthetic demo
  acts.ts      Splits a film into passages that look alike
  compose.ts   Lays out a poster as a Scene: shapes, text and hover zones in output pixels
  type.ts      Fits and sets the title
  scene.ts     The Scene itself
  svg.ts       Scene to SVG
  export.ts    Fonts, text measurement, scene to PNG, downloads
src/state/     The current film, at most one sampling job, and undo
src/ui/        Poster, film strip, inspector and toolbar (Base UI with custom CSS)
```

`composePoster` is a pure function, and the preview, the SVG and the PNG all draw the `Scene` it returns. The end-to-end tests compare the exported PNG and SVG of every layout, and read numbered test clips to prove that each sample is the right frame.

Pushes to `main` run every check, then deploy to GitHub Pages. See the [changelog](CHANGELOG.md) for what is new.

## Credits

- Interface built with [React](https://react.dev) and [Base UI](https://base-ui.com). Icons from [Phosphor](https://phosphoricons.com), MIT License.
- Type set in [Archivo](https://github.com/Omnibus-Type/Archivo) by Omnibus-Type, under the SIL Open Font License. The two files in `src/assets/fonts` are Latin subsets at fixed widths for the posters.
- OKLab by [Björn Ottosson](https://bottosson.github.io/posts/oklab/).
- The demo sequence and the test clips are original and generated by code in this repository.
- The example posters are made from open films of the Blender Foundation, all under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), sampled and recolored by Frameprint:
  _Big Buck Bunny_, © 2008 Blender Foundation, [bigbuckbunny.org](https://peach.blender.org);
  _Sintel_, © Blender Foundation, [durian.blender.org](https://durian.blender.org);
  _Tears of Steel_, (CC) Blender Foundation, [mango.blender.org](https://mango.blender.org);
  _Caminandes: Gran Dillama_, © Blender Foundation - www.caminandes.org, now at [caminandes.com](https://caminandes.com).
  The Blender Foundation is not involved in Frameprint.

Frameprint is released under the [MIT License](LICENSE).
