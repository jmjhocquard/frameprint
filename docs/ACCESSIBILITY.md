# Accessibility

Frameprint aims at WCAG 2.2, level AA. It has been checked with automated tools and by keyboard, but not by people who depend on assistive technology, and not with a screen reader.

- **Keyboard:** every action can be reached without a mouse. Elements on the poster are selected from the list of layers and moved with the arrow keys; the film strip is a slider. Shortcuts of a single key can be turned off, and the list of shortcuts is in the menu.
- **Focus** is always visible, stays within dialogs, returns to where it came from, and never disappears together with a button.
- **Names:** controls have names and states for screen readers. The end of an import, undo, errors and the marked frame are announced.
- **Color:** a frame is always named by its time and hex value too. Text on a poster gets the ink with the higher contrast, unless you choose another.
- **Motion:** with reduced motion requested, nothing moves by itself. Nothing flashes.
- **Zoom and size:** the workspace adapts from 320 pixels in width, and stays usable in low windows.
- **High contrast:** borders and selections use the colors of the system.

The browser tests run axe-core on the workspace with each of its seven panels, on the export dialog, an open list and an error message, on desktop and phone sizes. A tool finds only part of all possible problems, so reports are welcome in [the issues](https://github.com/jmjhocquard/frameprint/issues).

Known gaps: placing something freely with a pointer is easier than with the keyboard, and the poster itself is a picture whose contents are described only by its title and layers.
