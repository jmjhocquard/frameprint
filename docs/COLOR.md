# Color

How Frameprint gets from the pixels of a frame to the colors of a poster. The code is in `src/core/color.ts` (one frame) and `src/poster/palette.ts` (the palette of a film).

## What is measured

A frame is drawn on a canvas in sRGB, at its own size up to 1920 pixels on the longest side. The conversion from the video's color space is the browser's. A video that names no color matrix is read as BT.601 up to 576 lines and below 1280 pixels in width, and as BT.709 above, as players do. Transparent parts are shown on black. HDR film has not been tested.

Black bars are found in up to eight frames spread over the film, and left out if they are black in all of them and roughly centered. If a later frame shows something where the bars were, the scan starts over with the whole picture. The bars can also be kept on request.

Every frame is then read in one pass:

| Reading           | How it is made                                                                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Average           | Mean of all pixels in linear light, as if the picture were blurred on the screen. Averaging the sRGB values instead would come out too dark.                                         |
| Dominant          | The fullest neighborhood of 3 × 3 × 3 cells in a 16 × 16 × 16 histogram. Counting the neighborhood keeps a color on the border of two cells from losing to a smaller one.            |
| Palette           | Up to six main colors: the mean of every occupied cell of the histogram, grouped by k-means in OKLab. The starting points are fixed, so the same frame always gives the same colors. |
| Vivid             | The palette color with the best balance of colorfulness and area. Less than half a percent of the picture cannot win.                                                                |
| Muted             | The least colorful palette color that fills at least 8% of the frame. Near-black and near-white count only if there is nothing else.                                                 |
| Typical           | The palette color closest to all the others, weighted by area.                                                                                                                       |
| Highlight, shadow | Mean of the lightest and of the darkest tenth of the pixels.                                                                                                                         |
| Light             | Mean lightness, and the range without the outer 5% at either end.                                                                                                                    |
| Profile, grid     | Averages of 24 slices from top to bottom, and of 16 × 9 cells.                                                                                                                       |

OKLab was chosen because equal distances in it look about equally large, which RGB and HSL do not offer. The conversion is [Björn Ottosson's](https://bottosson.github.io/posts/oklab/).

## The palette of a film

The main colors of all samples are grouped again in OKLab, weighted by the area they cover. The settings change that step:

- **Size**: 2 to 16 colors.
- **Weight of colorful areas**: how much a difference in hue counts beside one in light. Above 1, small colorful areas survive next to large gray ones.
- **Weight of light areas**: how much light areas count beside dark ones. At 0 only the area counts.
- **Merge similar colors**: colors closer than this in OKLab become one.
- **Without near black, without near white**: lightness below 0.24, or above 0.9.
- **Lightness, saturation, contrast**: applied in OKLab after grouping. A color that a screen cannot show loses colorfulness until it can, and keeps its hue. Cutting off each channel by itself would turn a strong blue into purple.
- **Order**: by light, hue, area, time, or by hand.
- **Locked colors** stay as they are while the others are found again. A locked color stands for the film colors that look like it, so the film does not repeat them.
- **Other colors** starts the grouping from another color, which leads to a different and equally fair answer.

Two papers are mixed from the film: a light and a dark one in the hue of its most telling color. Text is charcoal or off-white, whichever has the higher contrast on the paper.

## Limits

All output is sRGB. Frameprint does not convert to CMYK, embeds no printer profile and makes no claim about how a print will match the screen.
