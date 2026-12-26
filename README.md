# Frameprint

**Turn motion into color.** Frameprint is a studio for posters made from films. It reads a video, finds its scenes and colors, and composes them into a print that you can design down to the last letter. Everything runs in your browser; the film never leaves your device.

[Open Frameprint](https://jmjhocquard.github.io/frameprint/)

![The Frameprint studio with the film Tears of Steel: artworks on the left, a poster of colored ridges in the middle, format and film on the right, and the film strip along the bottom](docs/screenshots/desktop.png)

The app opens on a built-in demo, a color sequence drawn by the code. Its posters say that it is not a film.

## Gallery

![Twelve finished posters from four open films, from lettering filled with the film's colors to woven stripes, arches, contour lines and large single frames](docs/artwork/gallery.jpg)

<sub>Exports from Frameprint, each one of the built-in looks with nothing changed but the title. Top: _Big Buck Bunny_ in Marquee, _Tears of Steel_ in Hill Country, _Caminandes: Gran Dillama_ in Front Row, _Sintel_ (trailer) in Sediment. Middle: _Gran Dillama_ in Arcade, _Sintel_ in Midnight Screening, _Tears of Steel_ in Loom, _Big Buck Bunny_ in Departures. Bottom: _Tears of Steel_ in Observatory, _Big Buck Bunny_ in Grid System, _Sintel_ in Three Acts, _Gran Dillama_ in Pressure Map. See [the credits](#credits) for the films and their licenses.</sub>

## What you can do

### Read a film

Drop a video on the page. Frameprint reads up to 240 moments of it, each at full resolution up to 1920 pixels, and finds scenes, fades, dark frames, repeats and black bars.

- **Choose the frames:** evenly in time, by scene, where the picture changes, by the most different colors, or by hand. Changing your mind needs no second reading.
- **Work on the film strip:** set in and out points, go from scene to scene, leave frames out, swap one for its neighbor, or change their order.
- **Look closer:** read more moments around a place, up to 600 for a film.
- **Know what you see:** the app says whether each frame was found by the times in the file, checked against them, or could not be checked.

### Choose an artwork

![All 33 artworks, drawn from the same film](docs/artwork/artworks.jpg)

There are 33, each with settings of its own: color fields, photographs, abstract forms, lettering and analysis. Sixteen **looks** combine an artwork with type, paper and layout. Save your own looks, and share them as files.

### Work with color

Every frame has seven colors to choose from, among them its average, its largest group and the one that stands out. The film as a whole gets a palette of 2 to 16 colors. Lock some, merge others, sort them, shift their lightness, saturation and contrast, or replace one with your own. Export the palette as CSS, JSON, GPL or ASE. [How colors are measured](docs/COLOR.md)

### Set the type

The library has 89 open font families from 34 foundries and designers, with 18 ready pairings. 33 of the families have a variable weight. Search by name, foundry, designer or kind, mark favorites, or bring your own TTF, OTF or WOFF2 file. Fields for title, director, year, credits and more place themselves, and any text can be set by hand: size, spacing, alignment, case, direction and color. [The fonts and their makers](docs/FONTS.md)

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
  <img src="docs/screenshots/mobile.png" width="300" alt="Frameprint on a phone: a poster of Gran Dillama above a choice of looks">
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

Reading a film took 6 to 12 seconds in Chromium and 11 to 18 in Firefox on a busy computer, for four films between one and twelve minutes; one of two hours took 6 in both. Another look then shows within a tenth of a second. An A1 poster takes half a second as PDF, and 6.5 to 8.5 seconds as a PNG at 300 dpi.

[How this was measured](docs/PERFORMANCE.md)

## Limits

- **A selection, not every frame.** Up to 240 moments are read at first, so a short shot can fall between two of them. Reading closer around a place helps.
- **Films of up to six hours**, and at least 0.2 seconds.
- **Colors are sRGB.** There is no CMYK conversion and no printer profile, and PDF files are not made for certified prepress. HDR film has not been tested.
- **The automatic main picture can be a blurred one.** Pick another on the film strip.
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

| Script                      | What it does                                                           |
| --------------------------- | ---------------------------------------------------------------------- |
| `pnpm dev`                  | Starts the development server                                          |
| `pnpm build`                | Type-checks and builds to `dist/`                                      |
| `pnpm preview`              | Serves the build under `/frameprint/`                                  |
| `pnpm lint` / `pnpm format` | Checks or fixes style with Biome                                       |
| `pnpm typecheck`            | Runs TypeScript                                                        |
| `pnpm test`                 | Runs the unit tests                                                    |
| `pnpm test:e2e`             | Runs the browser tests against the last build                          |
| `pnpm check`                | Runs all of the checks above, in order                                 |
| `pnpm screenshots <folder>` | Retakes the pictures on this page from a running preview and the films |
| `pnpm fixtures [names]`     | Rebuilds the test clips (needs FFmpeg)                                 |

To test in WebKit too, install it with `pnpm exec playwright install --with-deps webkit` and set `WEBKIT=1`.

### Tests

About 600 unit tests cover color, selection, the poster document, all artworks in several formats, type and the file writers. The browser tests run the production build in Chromium, Firefox and WebKit: they import numbered clips and check that every sample is the right frame (in WebKit, H.264 may be up to two frames off), compare exported PNG and SVG files, open damaged files, and look for accessibility faults. Each of them also fails on any console error or request to another site. `tests/accuracy` compares frames and colors with FFmpeg.

Every pull request runs the unit and browser tests; the comparison with FFmpeg is run by hand. Only a push to `main` that passes is deployed.

### Architecture

A film goes through a decoder in a worker into a _scan_: moments with their colors and a small picture. What you design is a _document_, plain JSON. Both together compose a _scene_, and the screen, SVG, PNG, JPEG, WebP and PDF all draw that scene. [Architecture](docs/ARCHITECTURE.md) has the details, [Document](docs/DOCUMENT.md) the file format, and [Release](docs/RELEASE.md) how versions are published and taken back.

## Credits

- **Films:** the posters and pictures on this page are made from open films of the Blender Foundation, all under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), sampled and recolored by Frameprint:
  _Big Buck Bunny_, © 2008 Blender Foundation, [bigbuckbunny.org](https://peach.blender.org);
  _Sintel_, © Blender Foundation, [durian.blender.org](https://durian.blender.org);
  _Tears of Steel_, (CC) Blender Foundation, [mango.blender.org](https://mango.blender.org);
  _Caminandes: Gran Dillama_, © Blender Foundation - www.caminandes.org, now at [caminandes.com](https://caminandes.com).
  The Blender Foundation is not involved in Frameprint.
- **Fonts:** 89 families under the SIL Open Font License, most of them from Velvetyne, Collletttivo, The League of Moveable Type, Omnibus-Type, IBM and Bold Monday, Vernon Adams and Etcetera Type Company. [All makers, versions and sources](docs/FONTS.md). The interface is set in [Special Gothic](https://github.com/AlistairMcCready/Special-Gothic) by Alistair McCready.
- **Libraries:** [React](https://react.dev), [Base UI](https://base-ui.com), [HarfBuzz](https://harfbuzz.github.io) for type and the [Brotli](https://github.com/google/brotli) decoder (MIT), and [Mediabunny](https://mediabunny.dev) for video files (MPL-2.0). Icons from [Phosphor](https://phosphoricons.com) (MIT).
- **Color:** OKLab by [Björn Ottosson](https://bottosson.github.io/posts/oklab/).
- The demo and the test clips are original and made by code in this repository.

Frameprint is released under the [MIT License](LICENSE). Fonts and libraries keep their own licenses, which are served with the app.
