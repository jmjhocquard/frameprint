import type { Locator } from '@playwright/test';
import {
  allow,
  chooseArtwork,
  closePanel,
  expect,
  FOLLOWS_SCROLL,
  idle,
  layer,
  marked,
  menu,
  open,
  outline,
  panel,
  storedSetting,
  test,
  titleField,
} from './support.ts';

test('tells where a color comes from, and goes there', async ({ page }) => {
  await open(page);
  await panel(page, 'Color');
  const colors = page.locator('.palette .color-trigger');
  await colors.nth(1).click();
  const pad = page.getByRole('dialog', { name: 'Color 2' });
  const places = pad.getByRole('button', { name: /^Go to .* in the film$/ });
  await expect(places.first()).toBeVisible();
  const time = (await places.last().innerText()).trim();
  await places.last().click();
  await expect(marked(page)).toHaveAttribute(
    'aria-valuetext',
    new RegExp(time.replace('.', '\\.')),
  );
});

test('takes a color out, and adds the one of the marked frame', async ({ page }) => {
  await open(page);
  await panel(page, 'Color');
  const colors = page.locator('.palette .color-trigger');
  const before = await colors.allTextContents();
  await colors.nth(2).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  const rest = before.filter((_, i) => i !== 2);
  await expect.poll(() => colors.allTextContents()).toEqual(rest);
  await page.getByRole('button', { name: 'Add color' }).click();
  await expect(colors).toHaveCount(before.length);
  expect((await colors.allTextContents()).slice(0, -1)).toEqual(rest);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(() => colors.allTextContents()).toEqual(before);
});

test('sorts layers with the pointer and with the keyboard', async ({ page }) => {
  await open(page);
  await panel(page, 'Layers');
  const rows = page.locator('.layers .layer');
  const names = () => page.locator('.layers .layer-name').allInnerTexts();
  const before = await names();
  // Texts that nobody has written are not among the layers, but on offer below them.
  expect(before).not.toContain('Subtitle');
  await expect(page.getByRole('button', { name: 'Subtitle', exact: true })).toBeVisible();

  const last = before.at(-1) as string;
  expect(last).toBe('Artwork');
  const from = await page.getByRole('button', { name: 'Move Artwork' }).boundingBox();
  const to = await rows.first().boundingBox();
  if (!from || !to) throw new Error('The layers are not on the page.');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 12, to.y + 20, { steps: 4 });
  await page.mouse.move(to.x + 12, to.y + 4, { steps: 4 });
  await expect(rows.first()).toHaveAttribute('data-gap', 'before');
  // Nothing has moved yet, and Escape is the way out.
  expect(await names()).toEqual(before);
  await page.mouse.up();
  await expect.poll(names).toEqual([last, ...before.slice(0, -1)]);
  await idle(page);
  const inFront = () =>
    page
      .locator('.poster [data-layer]')
      .evaluateAll((all) => all.at(-1)?.getAttribute('data-layer'));
  await expect.poll(inFront).toBe('art');

  const handle = page.getByRole('button', { name: 'Move Artwork' });
  await handle.press('ArrowDown');
  await expect.poll(names).toEqual([before[0], last, ...before.slice(1, -1)]);
  await expect(handle).toBeFocused();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(names).toEqual(before);

  await page.getByRole('button', { name: 'Subtitle', exact: true }).click();
  await expect(page.getByLabel('Subtitle', { exact: true })).toBeFocused();
  await page.keyboard.type('A crossing');
  await panel(page, 'Layers');
  expect(await names()).toContain('Subtitle');
});

test('adds a frame by its time, beginning at the marked one', async ({ page }) => {
  await open(page);
  await panel(page, 'Film');
  await marked(page).press('End');
  await marked(page).press('ArrowLeft');
  const field = page.getByLabel('Time of a frame to add');
  await field.click();
  await expect(field).toHaveValue(/^1:3\d\.\d$/);
  // Left as it is, it stays with the marked frame.
  await page.getByRole('tab', { name: 'Color', exact: true }).focus();
  await expect(field).toHaveValue('');
});

test('shows what the menu of the poster does', async ({ page }) => {
  await open(page);
  await chooseArtwork(page, 'Barcode');
  await panel(page, 'Words');
  await expect(titleField(page)).toBeVisible();
  const title = await layer(page, 'title').boundingBox();
  if (!title) throw new Error('The title is not on the page.');
  await page.mouse.click(title.x + title.width / 2, title.y + title.height / 2, {
    button: 'right',
  });
  const items = page.getByRole('menuitem');
  await expect(items.first()).toBeVisible();
  await expect(items.locator('svg')).toHaveCount(await items.count());
  await page.getByRole('menuitem', { name: 'Edit words' }).click();
  // The selected title has settings of the same name.
  await expect(page.locator('[data-field="title"]')).toBeFocused();
});

test('shows a font on the poster before it is chosen', async ({ page, problems }) => {
  allow(problems, FOLLOWS_SCROLL);
  await open(page);
  await panel(page, 'Type');
  const font = page.getByRole('combobox', { name: 'Font', exact: true }).first();
  const before = await outline(page, 'title');
  await font.click();
  await page.getByLabel('Search fonts').fill('anton');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByText('Trying Anton')).toBeVisible();
  await expect.poll(() => outline(page, 'title')).not.toBe(before);
  await page.keyboard.press('Escape');
  await expect(page.getByText('Trying Anton')).toHaveCount(0);
  await expect.poll(() => outline(page, 'title')).toBe(before);
  await expect(page.locator('.toolbar').getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('leads back from a long list to the settings of an artwork', async ({ page, problems }) => {
  allow(problems, FOLLOWS_SCROLL);
  await open(page);
  await panel(page, 'Artwork');
  const back = page.getByRole('button', { name: 'Settings of Palette' });
  await expect(back).toHaveCount(0);
  await page.getByRole('radio', { name: 'Palette', exact: true }).click();
  await back.click();
  await expect(page.getByRole('heading', { name: 'Palette', exact: true })).toBeInViewport();
  await expect(back).toHaveCount(0);
});

test('keeps the poster in view while a font is chosen @mobile', async ({ page, problems }) => {
  allow(problems, FOLLOWS_SCROLL);
  await open(page);
  await panel(page, 'Type');
  await page.getByRole('combobox', { name: 'Font', exact: true }).first().click();
  const list = page.getByRole('listbox', { name: 'Font' });
  await expect(list).toBeVisible();
  if (!page.viewportSize() || (page.viewportSize()?.width ?? 0) > 599) return;
  const [popup, poster] = await Promise.all([
    page.locator('.font-menu').boundingBox(),
    page.getByTestId('poster').boundingBox(),
  ]);
  expect(popup?.y).toBeGreaterThan((poster?.y ?? 0) + (poster?.height ?? 0) * 0.75);
});

/** A desk, a tablet, a phone on its side, and phones. */
const SIZES = [
  [1440, 900],
  [1024, 768],
  [844, 390],
  [390, 844],
  [320, 640],
] as const;

test('the window for a color leaves the poster in view', async ({ page }) => {
  await open(page);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await panel(page, 'Color');
    await page.getByRole('button', { name: /^Color 3, / }).click();
    const own = page.locator('.popover');
    await expect(own).toBeVisible();
    const [a, b] = [await own.boundingBox(), await page.getByTestId('poster').boundingBox()];
    if (!a || !b) throw new Error('Nothing to compare');
    const isApart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y >= b.y + b.height;
    expect(isApart, `${width} by ${height}`).toBe(true);
    expect(Math.min(a.x, a.y)).toBeGreaterThanOrEqual(0);
    expect(a.y + a.height).toBeLessThanOrEqual(height);
    const remove = own.getByRole('button', { name: 'Remove' });
    await remove.scrollIntoViewIfNeeded();
    await expect(remove).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(own).toHaveCount(0);
  }
});

test('the window for a color goes along when the color is moved', async ({ page }) => {
  await open(page);
  await panel(page, 'Color');
  await page.getByRole('button', { name: /^Color 2, / }).click();
  const own = page.locator('.popover');
  const middle = async (it: Locator) => {
    const box = await it.boundingBox();
    if (!box) throw new Error('Nothing to measure');
    return box.y + box.height / 2;
  };
  const before = await middle(own);
  const step = async (name: 'Move up' | 'Move down', to: number) => {
    await own.getByRole('button', { name }).click();
    await expect(page.getByRole('dialog', { name: `Color ${to}`, exact: true })).toBeVisible();
  };
  for (const to of [3, 4, 5, 6, 7]) await step('Move down', to);
  const color = page.getByRole('button', { name: /^Color 7, / });
  // Beside its color, or as close to it as the window allows.
  await expect.poll(() => middle(own)).toBeGreaterThan(before);
  const isBeside = async () => {
    const [a, y] = [await own.boundingBox(), await middle(color)];
    return !!a && a.y <= y && a.y + a.height >= y;
  };
  await expect.poll(isBeside).toBe(true);
  for (const to of [6, 5, 4, 3, 2]) await step('Move up', to);
  await expect.poll(async () => Math.abs((await middle(own)) - before)).toBeLessThanOrEqual(1);
});

test('what is selected shows its properties, and leaves the panel as it was', async ({ page }) => {
  await open(page);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await panel(page, 'Color');
    const at = async (id: string) => {
      // The poster finds its place anew after the window and the panel have changed.
      let last = '';
      const isStill = async () => {
        const [before, now] = [last, JSON.stringify(await layer(page, id).boundingBox())];
        last = now;
        return now === before;
      };
      await expect.poll(isStill, { intervals: [100] }).toBe(true);
      const box = await layer(page, id).boundingBox();
      if (!box) throw new Error(`No ${id}`);
      await page.mouse.click(box.x + box.width / 3, box.y + box.height / 2);
    };
    await at('title');
    await expect(page.getByRole('button', { name: 'Edit words' })).toBeInViewport();
    // Of a small screen the marked frame needs the room, so there it takes a second click.
    if (width >= 1000) {
      await at('art');
      await expect(page.getByRole('button', { name: 'Artwork settings' })).toBeInViewport();
    }
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('tab', { name: 'Color', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  }
});

test('a double click opens the words of a text while no panel is open', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await open(page);
  await page.getByRole('tab', { selected: true }).click();
  await expect(page.locator('.panel:not([hidden])')).toHaveCount(0);
  await idle(page);
  const box = await layer(page, 'title').boundingBox();
  if (!box) throw new Error('No title');
  // Near the edge, so that a poster that moves between the clicks is missed.
  await page.mouse.dblclick(box.x + 8, box.y + box.height / 2, { delay: 60 });
  await expect(titleField(page)).toBeFocused();
});

test('while no panel is open, a drag after a click moves by as much as the pointer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await open(page);
  await page.getByRole('tab', { selected: true }).click();
  await expect(page.locator('.panel:not([hidden])')).toHaveCount(0);
  await idle(page);
  const at = async () => {
    const box = await layer(page, 'title').boundingBox();
    if (!box) throw new Error('No title');
    return box;
  };
  const before = await at();
  const [x, y] = [before.x + 20, before.y + before.height / 2];
  await page.mouse.click(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 40, { steps: 4 });
  // Longer than the second click of two is waited for.
  await page.waitForTimeout(500);
  await page.mouse.move(x, y - 80, { steps: 4 });
  await page.mouse.up();
  const after = await at();
  expect(Math.abs(after.x - before.x)).toBeLessThan(8);
  expect(Math.abs(before.y - after.y - 80)).toBeLessThan(12);
  await expect(page.locator('.panel:not([hidden])')).toHaveCount(0);

  // Two clicks on what has no words lead to its properties.
  const art = await layer(page, 'art').boundingBox();
  if (!art) throw new Error('No artwork');
  await page.mouse.dblclick(art.x + art.width / 3, art.y + 40);
  await expect(page.getByRole('button', { name: 'Artwork settings' })).toBeInViewport();
});

test('goes on with the keyboard where the properties led', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await open(page);
  await panel(page, 'Looks');
  const box = await layer(page, 'art').boundingBox();
  if (!box) throw new Error('No artwork');
  const select = () => page.mouse.click(box.x + box.width / 3, box.y + box.height / 3);
  await select();
  const settings = page.getByRole('button', { name: 'Artwork settings' });
  await settings.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab', { name: 'Artwork', exact: true })).toBeFocused();
  await panel(page, 'Layers');
  await settings.focus();
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect(page.locator('.stage')).toBeFocused();
});

test('goes on at the poster when the properties in their own column go away', async ({ page }) => {
  await open(page);
  const box = await layer(page, 'art').boundingBox();
  if (!box) throw new Error('No artwork');
  await page.mouse.click(box.x + box.width / 3, box.y + box.height / 3);
  const settings = page.locator('.inspector').getByRole('button', { name: 'Artwork settings' });
  await settings.focus();
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect(page.locator('.stage')).toBeFocused();
});

test('leaves out the frame that is shown, and no other after it', async ({ page }) => {
  await open(page);
  const button = page.getByRole('button', { name: 'Leave out', exact: true });
  const words = page.locator('.moment-words');
  const time = await page.locator('.marked-time').innerText();
  await button.click();
  await expect(words).toContainText(`${time},`);
  await expect(words).toContainText('not in the poster');
  await expect(button).toHaveCount(0);
});

test('says when the colors of the palette are not on the poster', async ({ page }) => {
  await open(page);
  await chooseArtwork(page, 'Contact sheet');
  await panel(page, 'Color');
  await expect(page.getByText('changing these colors changes nothing')).toBeVisible();
  await expect(page.getByLabel('Lightness')).toHaveCount(0);
  await chooseArtwork(page, 'Barcode');
  await panel(page, 'Color');
  await expect(page.getByText('changing these colors changes nothing')).toHaveCount(0);
  const art = () => layer(page, 'art').evaluate((element) => element.innerHTML);
  const before = await art();
  await page.getByRole('button', { name: 'Use these colors' }).click();
  await expect(page.getByText('Every frame shows a color of its own')).toHaveCount(0);
  await expect.poll(art).not.toBe(before);
});

test('shows the fonts in view in their own letters at once', async ({ page, problems }) => {
  allow(problems, FOLLOWS_SCROLL);
  await open(page);
  await panel(page, 'Type');
  await page.getByRole('combobox', { name: 'Font', exact: true }).first().click();
  const list = page.locator('.font-list');
  await expect(list).toBeVisible();
  await expect
    .poll(() =>
      list.evaluate((element) => {
        const { top, bottom } = element.getBoundingClientRect();
        const seen = [...element.querySelectorAll<HTMLElement>('.font-sample')].filter((own) => {
          const box = own.getBoundingClientRect();
          return box.bottom > top + 1 && box.top < bottom - 1;
        });
        return seen.length > 0 && seen.every((own) => own.style.fontFamily !== '');
      }),
    )
    .toBe(true);
});

test('a finger that scrolls a panel changes nothing on the poster @mobile @chromium', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Touch flow');
  await open(page);
  const client = await page.context().newCDPSession(page);
  const swipe = async (x: number, y: number, dx: number, dy: number) => {
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', part: number) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx * part, y: y + dy * part, id: 1 }],
      });
    await touch('touchStart', 0);
    for (let i = 1; i <= 8; i++) await touch('touchMove', i / 8);
    await touch('touchEnd', 1);
  };
  const middleOf = async (it: Locator) => {
    const box = await it.boundingBox();
    if (!box) throw new Error('Nothing to touch');
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  const body = page.locator('.panel:not([hidden]) .panel-body');
  const scrolled = () => body.evaluate((element) => element.scrollTop);

  await panel(page, 'Artwork');
  const control = body.locator('.slider-control').first();
  const slider = control.getByRole('slider');
  await control.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const [before, value] = [await scrolled(), await slider.inputValue()];
  const thumb = await middleOf(control.locator('.slider-thumb'));
  const track = await control.boundingBox();
  if (!track) throw new Error('No track');
  // On the track, as far away from the bar as possible.
  const isLeft = thumb[0] - track.x > track.width / 2;
  const x = isLeft ? track.x + 12 : track.x + track.width - 12;
  await swipe(x, thumb[1], 0, -120);
  await expect.poll(scrolled).toBeGreaterThan(before + 60);
  expect(await slider.inputValue()).toBe(value);
  await control.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await swipe(...(await middleOf(control.locator('.slider-thumb'))), isLeft ? -60 : 60, 0);
  await expect.poll(() => slider.inputValue()).not.toBe(value);

  // The film runs under its mark. Whatever comes to lie there is marked, frame by frame.
  await closePanel(page);
  const strip = page.locator('.strip');
  const time = await marked(page).inputValue();
  const middle = await middleOf(strip);
  await swipe(...middle, 0, -60);
  expect(await marked(page).inputValue()).toBe(time);
  await swipe(...middle, -120, 0);
  await expect
    .poll(async () => Number(await marked(page).inputValue()))
    .toBeGreaterThan(Number(time) + 5);
  const isUnderMark = () =>
    page.evaluate(() => {
      const [element, input] = ['.strip', '.film-input'].map((s) => document.querySelector(s));
      const { value, max } = input as HTMLInputElement;
      const { scrollLeft, scrollWidth, clientWidth } = element as HTMLElement;
      return Math.abs(scrollLeft / (scrollWidth - clientWidth) - Number(value) / Number(max));
    });
  await expect.poll(isUnderMark).toBeLessThan(0.02);
  // The neighbor of a frame is less than a finger away, so there are buttons for it.
  // Once the film has come to rest.
  let last = '';
  await expect
    .poll(
      async () => {
        const [before, value] = [last, await marked(page).inputValue()];
        last = value;
        return value === before;
      },
      { intervals: [200] },
    )
    .toBe(true);
  const now = Number(last);
  await page.getByRole('button', { name: 'Frame after' }).tap();
  expect(Number(await marked(page).inputValue())).toBe(now + 1);
  await page.getByRole('button', { name: 'Frame before' }).tap();
  expect(Number(await marked(page).inputValue())).toBe(now);
  // A tap brings the frame below the finger to the mark.
  await page.touchscreen.tap(middle[0] + 100, middle[1]);
  await expect.poll(async () => Number(await marked(page).inputValue())).toBeGreaterThan(now + 5);
  await expect.poll(isUnderMark).toBeLessThan(0.02);
});

test('a button of the toolbar answers to the pointer', async ({ page }) => {
  await open(page);
  const button = page.locator('.toolbar').getByRole('button', { name: 'Import film' });
  const color = () => button.evaluate((element) => getComputedStyle(element).backgroundColor);
  const before = await color();
  await button.hover();
  await expect.poll(color).not.toBe(before);
});

test('a message stays below the poster', async ({ page }) => {
  await open(page);
  for (const [width, height] of [
    [1024, 768],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.getByTestId('file-input').setInputFiles({
      ...{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('No film') },
    });
    const message = page.locator('.message');
    await expect(message).toBeVisible();
    await expect
      .poll(async () => {
        const [a, b] = [
          await message.boundingBox(),
          await page.getByTestId('poster').boundingBox(),
        ];
        return !!a && !!b && a.y >= b.y + b.height - 1;
      })
      .toBe(true);
    await message.getByRole('button', { name: 'Dismiss' }).click();
    await expect(message).toHaveCount(0);
  }
});

test('the dark room is there from the first paint', async ({ page }) => {
  await page.addInitScript(() => {
    // The body is only there once everything in the head has run.
    new MutationObserver((_, observer) => {
      if (!document.body) return;
      Object.assign(window, { firstRoom: document.documentElement.dataset.room ?? 'light' });
      observer.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  await open(page);
  const first = () =>
    page.evaluate(() => (window as unknown as { firstRoom?: string }).firstRoom ?? 'unknown');
  expect(await first()).toBe('light');
  await menu(page, 'Dark room');
  await expect(page.locator('html')).toHaveAttribute('data-room', 'dark');
  await expect
    .poll(() => storedSetting(page, 'room').catch(() => null), { timeout: 10_000 })
    .toBe('dark');
  await page.reload();
  expect(await first()).toBe('dark');
  await idle(page);
  await expect(page.locator('html')).toHaveAttribute('data-room', 'dark');
});
