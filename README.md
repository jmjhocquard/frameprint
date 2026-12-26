# Frameprint

**Turn motion into color.** Frameprint is a studio for posters made from films. It reads a video, finds its scenes and colors, and composes them into a print that you can design down to the last letter. Everything runs in your browser; the film never leaves your device.

[Open Frameprint](https://jmjhocquard.github.io/frameprint/)

![The Frameprint studio with the film Tears of Steel: a poster of colored ridges fills the window, and below it the marked frame stands with its time and its colors beside the film strip](docs/screenshots/desktop.png)

The app opens on a short sequence drawn by the code. No film at hand? Open _Sintel_, _Big Buck Bunny_ or _Tears of Steel_ from the Film panel; their frames come with the app.

## Gallery

![Twelve finished posters from three open films, from blended frames and lettering filled with the film's colors to ridges, a spiral, nested squares and a grid of stills](docs/artwork/gallery.jpg)

<sub>Exports from Frameprint, each one of the built-in looks with nothing changed. Top: _Sintel_ in Double Exposure, _Big Buck Bunny_ in Marquee, _Tears of Steel_ in Hill Country, _Sintel_ in Long Exposure. Middle: _Tears of Steel_ in Swiss Diagonal, _Sintel_ in Midnight Screening, _Big Buck Bunny_ in Front Row, _Tears of Steel_ in Nautilus. Bottom: _Big Buck Bunny_ in Departures, _Sintel_ in Homage, _Tears of Steel_ in Grid System, _Big Buck Bunny_ in Sediment. See [the credits](#credits) for the films and their licenses.</sub>

## What you can do

### Read a film

Drop a video on the page. Frameprint reads up to 240 moments of it, each at full resolution up to 1920 pixels, and finds scenes, fades, dark frames, repeats and black bars.

- **Choose the frames:** evenly in time, by scene, where the picture changes, by the most different colors, or by hand. Changing your mind needs no second reading.
- **Find one exact frame:** its picture, its time and its colors stand beside the film. Step from frame to frame, by key or by finger, and use it or leave it out.
- **Work on the film strip:** set in and out points, go from scene to scene, leave frames out, swap one for its neighbor, or change their order.
- **Leave out what says little:** dark frames, even tones, repeats and end credits are skipped on a new poster, and can be brought back.
- **Look closer:** read more moments around a place, up to 600 for a film.
- **Know what you see:** the app says whether each frame was found by the times in the file, checked against them, or could not be checked.

### Choose an artwork

![All 39 artworks, drawn from the same film](docs/artwork/artworks.jpg)

There are 39, each with settings of its own: color fields, photographs, abstract forms, lettering and analysis. For artworks with one large picture, Frameprint suggests six frames that carry it.

22 **looks** combine an artwork with type, paper and layout. Rest the pointer on one to see it on your poster, and click to keep it; decide whether it may change the artwork, the colors, the type or the layout. Search them, star the ones you like, save your own, and share those as files.

### Work with color

Mark a frame, take one of its colors, and give it to the paper, the title, the palette or whatever is selected, with one press. In an artwork, a frame stands for one color, which you choose from seven kinds, among them its average, its largest group and the one that stands out. The film as a whole gets a palette of 2 to 16 colors. Lock some, merge others, sort them, shift their lightness, saturation and contrast, or replace one with your own. Each color shows where in the film it is, with the frames that have most of it. Export the palette as CSS, JSON, GPL or ASE. [How colors are measured](docs/COLOR.md)

### Set the type

The library has 89 open font families from 34 foundries and designers, with 19 ready pairings. 33 of the families have a variable weight. Search by name, foundry, designer or kind, and see a font on the poster before you choose it. Mark favorites, or bring your own TTF, OTF or WOFF2 file. Fields for title, director, year, credits and more place themselves, and any text can be set by hand: size, spacing, alignment, case, direction and color. [The fonts and their makers](docs/FONTS.md)

### Move everything

Nine layouts arrange the sheet. From there, every element can be moved, resized, turned, aligned, layered, locked or hidden, with guides that snap. Add texts, pictures from the film and color swatches. Everything can be undone.

### Print it

| Format   | Good for                                                                                     |
| -------- | -------------------------------------------------------------------------------------------- |
| **PDF**  | Print. Shapes and letters stay sharp at any size; bleed up to 10 mm and crop marks if needed |
| **PNG**  | Every pixel as it is, up to 20,000 a side, with its resolution written in                    |
| **SVG**  | Illustrator, Inkscape or Figma. Letters are outlines, so fonts are rarely needed             |
| **JPEG** | Photo labs and sharing                                                                       |
| **WebP** | The web                                                                                      |

There are 18 sheet sizes, from A5 to A1 and from 8 × 10 inches to the 27 × 40 inches of a one sheet, along with your own in millimeters, inches or pixels, at 72 to 600 dpi. The screen and every file are drawn from the same description of the poster.

### Come back later

Projects save themselves in your browser and are there on your next visit. Save one as a file to move it to another device; the file holds small pictures and colors of the film, not the video. Fonts of your own have to be imported there again.

<p>
  <img src="docs/screenshots/mobile.png" width="300" alt="Frameprint on a phone: a poster of Sintel, below it the marked frame with its colors, and the film that runs under a mark">
  <img src="docs/screenshots/mobile-color.png" width="300" alt="The palette of the same film on a phone, with the share of each color">
</p>

## Keyboard

| Keys                               | What they do                                |
| ---------------------------------- | ------------------------------------------- |
| Ctrl/⌘ + O, S, E                   | Import a film, save the project, export     |
| Ctrl/⌘ + Z, with Shift             | Undo, redo                                  |
| ← →, with Shift                    | Mark another frame, ten further             |
| Arrow keys on a selected element   | Move it, with Shift ten times as far        |
| Ctrl/⌘ + D, Delete, Ctrl/⌘ + \[ \] | Duplicate, remove, change the layer         |
| P, +, −, 0, 1                      | Poster alone, zoom, whole poster, real size |

The full list is in the app, where the shortcuts of a single key can be turned off. Every control works by keyboard and names itself to screen readers. [Accessibility](docs/ACCESSIBILITY.md)

## Privacy

Your film is never uploaded. There is no account, no analytics and no server of ours: the app is a set of static files on GitHub Pages, and its content security policy blocks requests to any other site.

Projects, imported fonts and your own looks are kept in this browser's storage until you delete them. They include small pictures of the film, but never the video itself. Exports and project files can carry its title and pictures, so look at them before you share. [More on privacy and security](docs/PRIVACY.md)

## Browsers

| Browser                         | State                                                                             |
| ------------------------------- | --------------------------------------------------------------------------------- |
| Chrome, Edge and other Chromium | Tested in Chromium. Decodes frames exactly                                        |
| Firefox                         | Tested. Decodes frames exactly                                                    |
| Safari                          | **Not tested.** WebKit for Linux, which shares its engine, passes with exceptions |
| Phones and tablets              | Tested as emulated screens and touch in Chromium, not on real devices             |

Which films open depends on the codecs of your browser. H.264 in MP4 and VP9 in WebM are the safest choices. [Details and exceptions](docs/BROWSERS.md)

## Speed

Reading a film took about 12 seconds in Chromium on a very busy computer, for three films between one and twelve minutes, and 3 seconds for one of two hours. Firefox needs longer. Another look then shows within a tenth of a second in Chromium. An A1 poster takes less than a second as PDF, and 10 to 26 seconds as a PNG at 300 dpi. An idle computer is faster.

[How this was measured](docs/PERFORMANCE.md)

## Limits

- **A selection, not every frame.** Up to 240 moments are read at first, so a short shot can fall between two of them. Reading closer around a place helps.
- **Films of up to six hours**, and at least 0.2 seconds.
- **Colors are sRGB.** There is no CMYK conversion and no printer profile, and PDF files are not made for certified prepress. HDR film has not been tested.
- **The automatic main picture can be a blurred one.** Pick another of the six that are suggested, or any on the film strip.
- **Letters that no bundled font has**, such as Chinese or Japanese, come from the fonts of your device. They look right in PNG and PDF; an SVG shows them in whatever font the next device has.
- **JPEG and WebP** need the whole picture at once, so browsers limit their size. PNG and PDF go further.
- **A project keeps small pictures.** For sharp photographs in a large print, Frameprint reads the video again, so it asks for the file if the project was reopened.
- **Storage belongs to the browser.** If you clear its data, the projects are gone. Save important ones as files.

## Development

You need Node.js 24 or later and [pnpm](https://pnpm.io) 11.

```sh
pnpm install
pnpm exec playwright install chromium firefox   # once, for the browser tests
pnpm dev                                        # http://localhost:4331/frameprint/
```

| Script                      | What it does                                             |
| --------------------------- | -------------------------------------------------------- |
| `pnpm dev`                  | Starts the development server                            |
| `pnpm build`                | Type-checks and builds to `dist/`                        |
| `pnpm preview`              | Serves the build under `/frameprint/`                    |
| `pnpm lint` / `pnpm format` | Checks or fixes style with Biome                         |
| `pnpm typecheck`            | Runs TypeScript                                          |
| `pnpm test`                 | Runs the unit tests                                      |
| `pnpm test:e2e`             | Runs the browser tests against the last build            |
| `pnpm check`                | Runs all of the checks above, in order                   |
| `pnpm screenshots`          | Retakes the pictures on this page from a running preview |
| `pnpm fixtures [names]`     | Rebuilds the test clips (needs FFmpeg)                   |

To test in WebKit too, install it with `pnpm exec playwright install --with-deps webkit` and set `WEBKIT=1`.

### Tests

About 800 unit tests cover color, selection, the poster document, all artworks in several formats, type and the file writers. The browser tests run the production build in Chromium, Firefox and WebKit: they import numbered clips and check that every sample is the right frame (in WebKit, H.264 may be up to two frames off), compare exported PNG and SVG files, open damaged files, and look for accessibility faults. Each of them also fails on any console error or request to another site. `tests/accuracy` compares frames and colors with FFmpeg.

Every pull request runs the unit and browser tests; the comparison with FFmpeg is run by hand. Only a push to `main` that passes is deployed.

### Architecture

A film goes through a decoder in a worker into a _scan_: moments with their colors and a small picture. What you design is a _document_, plain JSON. Both together compose a _scene_, and the screen, SVG, PNG, JPEG, WebP and PDF all draw that scene. [Architecture](docs/ARCHITECTURE.md) has the details, [Document](docs/DOCUMENT.md) the file format, and [Release](docs/RELEASE.md) how versions are published and taken back.

## Credits

- **Films:** the posters and pictures on this page are made from open films of the Blender Foundation, all under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), sampled and recolored by Frameprint. The app brings small still frames of them along to try; those files are not under the MIT License:
  _Big Buck Bunny_, © 2008 Blender Foundation, [bigbuckbunny.org](https://peach.blender.org);
  _Sintel_, © Blender Foundation, [durian.blender.org](https://durian.blender.org);
  _Tears of Steel_, (CC) Blender Foundation, [mango.blender.org](https://mango.blender.org).
  The Blender Foundation is not involved in Frameprint.
- **Fonts:** 89 families under the SIL Open Font License, most of them from Velvetyne, Collletttivo, The League of Moveable Type, Omnibus-Type, IBM and Bold Monday, Vernon Adams and Etcetera Type Company. [All makers, versions and sources](docs/FONTS.md). The interface is set in [Special Gothic](https://github.com/AlistairMcCready/Special-Gothic) by Alistair McCready.
- **Libraries:** [React](https://react.dev), [Base UI](https://base-ui.com), [HarfBuzz](https://harfbuzz.github.io) for type and the [Brotli](https://github.com/google/brotli) decoder (MIT), and [Mediabunny](https://mediabunny.dev) for video files (MPL-2.0). Icons from [Phosphor](https://phosphoricons.com) (MIT).
- **Color:** OKLab by [Björn Ottosson](https://bottosson.github.io/posts/oklab/).
- The demo and the test clips are original and made by code in this repository.

Frameprint is released under the [MIT License](LICENSE). Fonts and libraries keep their own licenses, which are served with the app.
