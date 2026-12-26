# Privacy and security

## What leaves the device

Nothing. Frameprint is a set of static files. It has no server, no account, no analytics, no cookies and no service worker. GitHub Pages, which serves the files, sees the requests for them, as with any website. The three films to try are such files too: small still frames from the same address, loaded when you open one.

- The page has a content security policy with `default-src 'self'`. A request to another site is blocked by the browser itself. Four things are allowed on top: compiling WebAssembly from the same site, which sets the type, inline styles, and pictures and video that the page itself provides.
- Every browser test fails if the page asks for anything outside its own address.
- For version 2.0.0, the network log of Chromium was recorded while a film was imported, designed, saved and exported. It held requests to the app's own address only, all of them GET requests without content.

## What stays in the browser

IndexedDB, in the browser you use and for this site only:

| Kept               | Contents                                                                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Projects           | The design, the words typed into it, and a small picture of the poster                                                                    |
| What was read      | Times, colors and small pictures (512 pixels or less) of up to 600 moments, and the name, size, dimensions, length and format of the file |
| Imported fonts     | The font files                                                                                                                            |
| Looks and settings | Your own looks, export presets, favorite looks and fonts, recent fonts, sizes of the panels and choices of the interface                  |

The video is not among them. What was read of a film goes when the last project that uses it is deleted. Clearing the data of the site removes everything.

## What is in the files you share

- **Posters** show what you see. The file name comes from the title. SVG and PDF files also hold the title, and the whole of any picture that is shown cropped.
- **Project files** hold the design, the name of the video file, and the small pictures and colors of the film.
- **Look files** hold a design without the film.

## Files from others

Project, look and font files are treated as unknown data. They are read field by field into new objects, with limits for sizes, counts and ranges; anything unknown is left out. Pictures have to be JPEG data inside the file, so a project cannot make the page load something. Text is written into SVG and PDF as text, never as code. See [the poster document](DOCUMENT.md).

Report a security problem through [the issues](https://github.com/jmjhocquard/frameprint/issues), without details that would harm others.
