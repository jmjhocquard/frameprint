import {
  allow,
  chooseArtwork,
  closePanel,
  expect,
  FOLLOWS_SCROLL,
  frameOptions,
  idle,
  importFilm,
  layer,
  marked,
  menu,
  open,
  panel,
  REEL,
  type Rgb,
  readPixels,
  save,
  storedSetting,
  test,
} from './support.ts';

/** Choosing a frame and giving its color to the poster, which the whole workspace is built around. */

const hexOf = (rgb: string) =>
  `#${(rgb.match(/\d+/g) ?? [])
    .slice(0, 3)
    .map((v) => Number(v).toString(16).padStart(2, '0'))
    .join('')}`;

/** With the least height of the poster: about what 2.1.0 gave it when a frame was being chosen. */
for (const [width, height, least] of [
  [1440, 900, 650],
  [1024, 768, 490],
  [820, 1180, 605],
  [820, 700, 455],
  [740, 600, 355],
  [390, 844, 309],
  [360, 640, 194],
  [320, 640, 194],
  [844, 390, 318],
  [667, 375, 303],
  // As low as a phone and as wide as a desk: the film stands beside the poster there too.
  [1024, 440, 200],
] as const) {
  test(`shows picture, time, colors and film together at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await closePanel(page);
    const film = await page.locator('.strip').boundingBox();
    if (!film) throw new Error('No film');
    await page.mouse.click(film.x + film.width * 0.7, film.y + 10);
    const colors = page.getByRole('radiogroup', { name: 'Colors of this frame' });
    for (const part of [page.locator('.marked img'), page.locator('.marked-time'), colors]) {
      // WebKit rounds what it reports, so the whole of it can be a little less than 1.
      await expect(part).toBeInViewport({ ratio: 0.99 });
    }
    await expect(page.locator('.strip')).toBeInViewport({ ratio: 0.99 });
    expect(film.width).toBeGreaterThan(200);
    const poster = await page.getByTestId('poster').boundingBox();
    expect(poster?.height).toBeGreaterThanOrEqual(least);
    // Nothing of a button may lie outside of it, or of the window.
    const cut = await page.locator('.timeline').evaluate((timeline) =>
      [...timeline.querySelectorAll('button')]
        .filter((b) => b.checkVisibility())
        .filter(
          (b) => b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().right > innerWidth,
        )
        .map((b) => b.getAttribute('aria-label') ?? b.textContent),
    );
    expect(cut).toEqual([]);
  });
}

test('gives a color of the frame to paper, title and palette, each in one step', async ({
  page,
}) => {
  await open(page);
  const colors = page.getByRole('radiogroup', { name: 'Colors of this frame' }).getByRole('radio');
  await expect(colors.first()).toBeChecked();
  const usual = await colors.first().getAttribute('title');
  await colors.nth(1).click();
  await expect(colors.nth(1)).toBeChecked();
  const hex = (await colors.nth(1).getAttribute('aria-label')) as string;
  expect(hex).toMatch(/^#[0-9a-f]{6}$/);
  await expect(page.getByRole('button', { name: new RegExp(`^Copy ${hex}`) })).toBeVisible();

  const paper = page.getByRole('button', { name: 'Color the paper' });
  const sheet = page.locator('.poster rect').first();
  await paper.click();
  await expect.poll(() => sheet.getAttribute('fill')).toBe(hex);
  await expect(page.getByText(`The paper is ${hex}`)).toHaveRole('status');
  await expect(paper).toBeDisabled();
  // Whoever works with the keyboard stays where the button was.
  await expect(paper).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => sheet.getAttribute('fill')).not.toBe(hex);
  await expect(paper).toBeEnabled();

  await page.getByRole('button', { name: 'Color the title' }).click();
  const ink = () =>
    layer(page, 'title')
      .locator('path')
      .first()
      .evaluate((path) => getComputedStyle(path).fill);
  await expect.poll(async () => hexOf(await ink())).toBe(hex);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => hexOf(await ink())).not.toBe(hex);

  await panel(page, 'Color');
  const palette = page.getByRole('button', { name: /^Color \d+, #/ });
  const count = await palette.count();
  await page.getByRole('button', { name: 'Add to the palette' }).click();
  await expect(palette).toHaveCount(count + 1);
  await expect(palette.last()).toHaveAccessibleName(new RegExp(hex));
  await page.keyboard.press('ControlOrMeta+z');
  await expect(palette).toHaveCount(count);

  // Another frame begins with the color that the poster takes from it.
  await page.getByRole('button', { name: 'Frame after' }).click();
  await expect(colors.first()).toBeChecked();
  expect(await colors.first().getAttribute('title')).not.toBe(usual);
});

test('says so when a color joins a palette that the artwork does not show', async ({ page }) => {
  await open(page);
  await chooseArtwork(page, 'Barcode');
  await page.getByRole('button', { name: 'Add to the palette' }).click();
  const message = page.locator('.message').filter({ hasText: 'Added to the palette.' });
  await message.getByRole('button', { name: 'Use the palette' }).click();
  await panel(page, 'Color');
  await expect(page.getByRole('switch', { name: /^Only colors of the palette/ })).toBeChecked();
});

test('says so when title and paper get the same color', async ({ page }) => {
  await open(page);
  const [paper, title] = ['Color the paper', 'Color the title'].map((name) =>
    page.getByRole('button', { name }),
  );
  if (!paper || !title) throw new Error('No buttons');
  const message = page.locator('.message').filter({ hasText: 'nearly the same color' });
  // In either order, and the way back is in the message.
  for (const [first, second] of [
    [paper, title],
    [title, paper],
  ] as const) {
    await first.click();
    await expect(message).toHaveCount(0);
    await second.click();
    await message.getByRole('button', { name: 'Undo' }).click();
    await expect(message).toHaveCount(0);
    await expect(first).toBeDisabled();
    await expect(second).toBeEnabled();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(first).toBeEnabled();
  }
});

test('a message about the colors goes with the next change', async ({ page }) => {
  await open(page);
  const colors = page.getByRole('radiogroup', { name: 'Colors of this frame' }).getByRole('radio');
  const message = page.locator('.message').filter({ hasText: 'nearly the same color' });
  const title = page.getByRole('button', { name: 'Color the title' });
  const loseTitle = async () => {
    await colors.nth(1).click();
    await page.getByRole('button', { name: 'Color the paper' }).click();
    await title.click();
    await expect(message).toBeVisible();
  };
  // The title is brought back with another color, so there is nothing left to say.
  await loseTitle();
  await colors.nth(4).click();
  await title.click();
  await expect(message).toHaveCount(0);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ControlOrMeta+z');
  // Its Undo would take back whatever came last, such as the choice of a frame.
  await loseTitle();
  await page.locator('.use-toggle').click();
  await expect(message).toHaveCount(0);
});

test('a message on a phone leaves the buttons of the frame free', async ({ page }) => {
  await open(page);
  for (const [width, height] of [
    [390, 844],
    [320, 640],
  ] as const) {
    await page.setViewportSize({ width, height });
    await closePanel(page);
    for (const name of ['Color the paper', 'Color the title']) {
      await page.getByRole('button', { name }).click();
    }
    const message = page.locator('.message').filter({ hasText: 'nearly the same color' });
    await expect(message).toBeInViewport({ ratio: 0.99 });
    const [top, bottom] = await Promise.all([
      message.boundingBox().then((box) => box?.y ?? 0),
      page
        .locator('.use-color')
        .boundingBox()
        .then((box) => (box ? box.y + box.height : Number.NaN)),
    ]);
    expect(top).toBeGreaterThanOrEqual(bottom);
    await message.getByRole('button', { name: 'Undo' }).click();
    await page.keyboard.press('ControlOrMeta+z');
  }
});

test('keeps the colors of a frame in a high contrast mode', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await open(page);
  const shown = await page
    .locator('.frame-color')
    .evaluateAll((all) =>
      all.map((e) => [getComputedStyle(e).backgroundColor, e.getAttribute('aria-label')]),
    );
  expect(shown.length).toBeGreaterThan(1);
  for (const [color, label] of shown) expect(label).toContain(hexOf(color as string));
  // The mark on the film would be a background like any other, and so not be seen.
  const [mark, film] = await page.locator('.gate').evaluate((gate) => {
    const own = getComputedStyle(gate).backgroundColor;
    return [own, getComputedStyle(gate.closest('.timeline') as Element).backgroundColor];
  });
  expect(mark).not.toBe(film);
  // The outline of the focus is one of the system, which shows on any page.
  await page.locator('.frame-color').first().focus();
  await page.keyboard.press('ArrowRight');
  const outline = await page.locator('.frame-color:focus-visible').evaluate((e) => {
    const probe = e.ownerDocument.body.appendChild(e.ownerDocument.createElement('i'));
    probe.style.color = 'Highlight';
    return [getComputedStyle(e).outlineColor, getComputedStyle(probe).color];
  });
  expect(outline[0]).toBe(outline[1]);
});

test('a message can be answered while something is selected', async ({ page }) => {
  await open(page);
  await chooseArtwork(page, 'Barcode');
  const box = await layer(page, 'facts').boundingBox();
  if (!box) throw new Error('No facts');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('complementary', { name: 'Properties' })).toBeVisible();
  await page.getByRole('button', { name: 'Add to the palette' }).click();
  // A click fails if the column of the properties lies over the button.
  const message = page.locator('.message').filter({ hasText: 'Added to the palette.' });
  await message.getByRole('button', { name: 'Dismiss' }).click();
  await expect(message).toHaveCount(0);
});

test('a double click on a text of its own leads to its words', async ({ page }) => {
  await open(page);
  await panel(page, 'Layers');
  await page.locator('.panel').getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Text', exact: true }).click();
  const words = page.locator('[data-field="own-text"]');
  await expect(words).toHaveValue('New text');
  await panel(page, 'Artwork');
  await page.locator('.stage').focus();
  await page.keyboard.press('Escape');
  await expect(words).toHaveCount(0);
  const box = await page.locator('.poster [data-layer]').last().boundingBox();
  if (!box) throw new Error('No text');
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(words).toBeFocused();
  // They are in the column, so the open panel stays.
  await expect(page.getByRole('tab', { name: 'Artwork', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('a text that is hidden leaves the color to the title', async ({ page }) => {
  await open(page);
  const box = await layer(page, 'facts').boundingBox();
  if (!box) throw new Error('No facts');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('button', { name: 'Color Film facts' })).toBeEnabled();
  await panel(page, 'Layers');
  await page.getByRole('button', { name: 'Hide Film facts' }).click();
  await expect(page.getByRole('button', { name: 'Color the title' })).toBeEnabled();
});

test('a selected text takes the color instead of the title', async ({ page }) => {
  await open(page);
  const box = await layer(page, 'facts').boundingBox();
  if (!box) throw new Error('No facts');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('complementary', { name: 'Properties' })).toBeVisible();
  await page.getByRole('button', { name: 'Color Film facts' }).click();
  await expect(page.getByRole('button', { name: 'Undo color' })).toBeVisible();
  await page.locator('.stage').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('complementary', { name: 'Properties' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Color the title' })).toBeVisible();
});

test('the properties cover no part of a wide poster', async ({ page }) => {
  await open(page);
  await panel(page, 'Sheet');
  await page.getByRole('button', { name: 'Turn on its side' }).click();
  await idle(page);
  const poster = page.getByTestId('poster');
  const before = await poster.boundingBox();
  const title = await layer(page, 'title').boundingBox();
  if (!before || !title) throw new Error('No poster');
  await page.mouse.click(title.x + title.width / 2, title.y + title.height / 2);
  const column = page.getByRole('complementary', { name: 'Properties' });
  await expect(column).toBeVisible();
  await expect
    .poll(async () => {
      const [a, b] = [await poster.boundingBox(), await column.boundingBox()];
      return !!a && !!b && a.x + a.width <= b.x;
    })
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(column).toHaveCount(0);
  await expect.poll(async () => (await poster.boundingBox())?.width).toBeCloseTo(before.width, 0);
});

test('from a video over an exact frame and its color to the file', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await importFilm(page, 'six-colors.webm');
  // The panel has given its room to the poster and the film.
  await expect(page.locator('.panel:not([hidden])')).toHaveCount(0);
  const last = Number(await marked(page).getAttribute('max'));
  await marked(page).fill(String(Math.round((3.5 / 6) * last)));
  const at = Number(await marked(page).inputValue());
  await page.getByRole('button', { name: 'Frame before' }).click();
  await expect(marked(page)).toHaveValue(String(at - 1));
  const color = page.getByRole('radiogroup', { name: 'Colors of this frame' }).getByRole('radio');
  const hex = (await color.first().getAttribute('aria-label'))?.slice(0, 7) ?? '';
  const rgb = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;
  for (const [i, v] of (REEL[3] as Rgb).entries()) {
    expect(Math.abs((rgb[i] as number) - v)).toBeLessThanOrEqual(9);
  }
  await page.getByRole('button', { name: 'Color the paper' }).click();
  const { bytes } = await save(page, 'PNG');
  const { colors } = await readPixels(page, bytes, 'image/png', [[4, bytes.readUInt32BE(20) - 4]]);
  for (const [i, v] of rgb.entries()) {
    expect(Math.abs((colors[0]?.[i] as number) - v)).toBeLessThanOrEqual(1);
  }
});

test('shows the marked frame small or large on a phone, and keeps it so', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await closePanel(page);
  const height = async () => (await page.getByTestId('poster').boundingBox())?.height ?? 0;
  const usual = await height();
  const card = page.getByRole('region', { name: 'Marked frame' });
  const picture = card.locator('button.marked');
  const paper = card.getByRole('button', { name: 'Color the paper' });
  const copy = card.getByRole('button', { name: /^Copy #/ });
  await expect(copy).toBeVisible();
  // Whoever works with the keyboard stays on the button, both ways.
  await picture.press('Enter');
  await expect(picture).toHaveAccessibleName('Show the frame larger');
  await expect(picture).toBeFocused();
  await picture.press('Enter');
  await expect(copy).toBeVisible();
  await expect(picture).toBeFocused();
  await page.getByRole('button', { name: 'Show the frame smaller' }).click();
  // The poster gets the room, and the colors can still be chosen and used.
  await expect.poll(height).toBeGreaterThan(usual + 40);
  await expect(copy).toHaveCount(0);
  for (const part of [picture, paper, page.getByRole('button', { name: 'Frame after' })]) {
    await expect(part).toBeInViewport({ ratio: 0.99 });
  }
  const color = card.getByRole('radio').nth(2);
  await color.click();
  await paper.click();
  const hex = (await color.getAttribute('aria-label')) as string;
  await expect(page.locator('.poster rect').first()).toHaveAttribute('fill', hex);
  await expect.poll(() => storedSetting(page, 'frame-large')).toBe(false);
  await page.reload();
  await idle(page);
  await closePanel(page);
  await expect(picture).toHaveAccessibleName('Show the frame larger');
  await menu(page, 'Reset the workspace');
  await expect(picture).toHaveAccessibleName('Show the frame smaller');
});

test('a panel on a phone lies where the film was, and leads back to it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await closePanel(page);
  await panel(page, 'Color');
  await expect(page.locator('.timeline')).toHaveCount(0);
  const back = page.getByRole('button', { name: 'Back to the film' });
  await back.focus();
  await page.keyboard.press('Enter');
  await expect(marked(page)).toBeFocused();
  await frameOptions(page);
  await expect(page.getByRole('radiogroup', { name: 'On the poster' })).toBeInViewport();
});

test('a mouse pulls the running film, and a click without a pull marks', async ({
  page,
  problems,
}) => {
  // The words about the marked frame follow the film, which is what it is for.
  allow(problems, FOLLOWS_SCROLL);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await closePanel(page);
  const at = async () => Number(await marked(page).inputValue());
  // Coming into view, the film marks nothing by itself.
  const wide = await at();
  expect(wide).toBeGreaterThan(40);
  expect(wide).toBeLessThan(80);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.waitForTimeout(300);
  expect(await at()).toBe(wide);
  await page.setViewportSize({ width: 390, height: 844 });
  const film = await page.locator('.strip').boundingBox();
  if (!film) throw new Error('No film');
  const [x, y] = [film.x + film.width / 2, film.y + 20];
  const first = await at();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 120, y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(at).toBeGreaterThan(first + 5);
  const second = await at();
  await page.mouse.click(x - 100, y);
  await expect.poll(at).toBeLessThan(second - 3);
  // The keys go from frame to frame, and the film follows.
  const third = await at();
  await marked(page).press('ArrowRight');
  expect(await at()).toBe(third + 1);
});

test('a tap right after a step marks the frame below the finger', async ({ page, problems }) => {
  allow(problems, FOLLOWS_SCROLL);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await closePanel(page);
  const at = async () => Number(await marked(page).inputValue());
  const first = await at();
  // The step moves the film, which is not a film that a finger could want to stop.
  await page.locator('.strip').evaluate(async (strip) => {
    const moved = new Promise((resolve) => {
      strip.addEventListener('scroll', resolve, { once: true });
    });
    const step = document.querySelector('.frame-steps button:last-child') as HTMLElement;
    step.click();
    await moved;
    const { left, width, top } = strip.getBoundingClientRect();
    const film = strip.querySelector('.film') as HTMLElement;
    for (const kind of ['pointerdown', 'pointerup']) {
      film.dispatchEvent(
        new PointerEvent(kind, {
          ...{ bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 7, button: 0 },
          ...{ clientX: left + width / 2 + 100, clientY: top + 20 },
        }),
      );
    }
  });
  await expect.poll(at).toBeGreaterThan(first + 5);
});

test('a finger that stops the running film marks nothing', async ({ page, problems }) => {
  allow(problems, FOLLOWS_SCROLL);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await closePanel(page);
  const at = async () => Number(await marked(page).inputValue());
  const first = await at();
  /** A tap beside the mark, while the film moves or after it has come to rest. */
  const tap = (isMoving: boolean) =>
    page.locator('.strip').evaluate(async (strip, moving) => {
      const frame = () => new Promise(requestAnimationFrame);
      if (moving) {
        for (let i = 0; i < 5; i++) {
          strip.scrollLeft += 40;
          await frame();
        }
        await frame();
      }
      const input = strip.querySelector('input') as HTMLInputElement;
      const before = Number(input.value);
      const { left, width, top } = strip.getBoundingClientRect();
      const film = strip.querySelector('.film') as HTMLElement;
      for (const kind of ['pointerdown', 'pointerup']) {
        film.dispatchEvent(
          new PointerEvent(kind, {
            ...{ bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 7, button: 0 },
            ...{ clientX: left + width / 2 + 120, clientY: top + 20 },
          }),
        );
      }
      return before;
    }, isMoving);
  const stopped = await tap(true);
  expect(stopped).toBeGreaterThan(first);
  await page.waitForTimeout(300);
  expect(await at()).toBe(stopped);
  await tap(false);
  await expect.poll(at).toBeGreaterThan(stopped);
});
