import {
  allow,
  chooseArtwork,
  expect,
  FOLLOWS_SCROLL,
  idle,
  layer,
  marked,
  open,
  outline,
  panel,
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
