import {
  expect,
  expectImported,
  frameOptions,
  idle,
  importFile,
  menu,
  open,
  panel,
  projectName,
  test,
  titleField,
} from './support.ts';

const FILMS = ['Sintel', 'Big Buck Bunny', 'Tears of Steel'] as const;

test('the first visit begins with the film, and with films to try', async ({ page }) => {
  await open(page);
  const film = page.getByRole('tabpanel', { name: 'Film', exact: true });
  await expect(film).toBeVisible();
  await expect(film.getByRole('button', { name: 'Import film' })).toBeVisible();
  for (const name of FILMS) {
    const picture = film.getByRole('button', { name, exact: true }).locator('img');
    await picture.scrollIntoViewIfNeeded();
    await expect(picture).toHaveJSProperty('complete', true);
    expect(await picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(300);
  }
});

test('a film to try gives its room on a small screen to the poster and the film', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  // The first of them can be seen without moving anything.
  expect((await page.locator('.try-films').boundingBox())?.y).toBeLessThan(700);
  const sintel = page.getByRole('button', { name: 'Sintel', exact: true });
  await sintel.focus();
  await page.keyboard.press('Enter');
  await expect(projectName(page)).toContainText('Sintel');
  await expect(page.locator('.panel:not([hidden])')).toHaveCount(0);
  await expect(page.locator('.marked img')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.strip')).toBeInViewport({ ratio: 1 });
  // The button is not there any more, and the keyboard goes on at the film.
  await expect(page.locator('.film-input')).toBeFocused();
});

test('a film to try opens with its credit, and is kept only once it is changed', async ({
  page,
}) => {
  await open(page);
  await panel(page, 'Film');
  for (const name of FILMS) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(projectName(page)).toContainText(name);
    await idle(page);
    await expect(page.getByRole('heading', { name: new RegExp(`^${name}, 20`) })).toBeVisible();
    await expect(page.getByRole('link', { name: /Blender Foundation/ })).toBeVisible();
    // The keys that offer it: the video can be had, but is not part of the demo.
    await expect(page.getByRole('button', { name: 'Choose the video' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'offer it for download' })).toBeVisible();
  }
  await expect(page.getByText('Saved in this browser')).toHaveCount(0);
  await menu(page, 'Projects…');
  const dialog = page.getByRole('dialog', { name: 'Projects' });
  await expect(dialog.getByText('Nothing here yet')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Sintel', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  await panel(page, 'Words');
  await expect(page.getByLabel('Credits', { exact: true })).toHaveValue(/Blender Foundation/);
  await titleField(page).fill('Steel');
  await expect(page.getByText('Saved in this browser')).toBeVisible();
  await page.reload();
  await idle(page);
  await expect(projectName(page)).toContainText('Steel');
  // Going on with a project begins at the poster, as large as it can be, and at its film.
  await expect(page.locator('.panel:not([hidden])')).toHaveCount(0);
  await expect(page.locator('.marked img')).toBeInViewport({ ratio: 1 });
});

test('a film to try that does not arrive leaves the poster alone', async ({ page, problems }) => {
  await open(page);
  await panel(page, 'Film');
  await page.route('**/demos/sintel.json', (route) => route.fulfill({ status: 404, body: '' }));
  await page.getByRole('button', { name: 'Sintel', exact: true }).click();
  const message = page.getByRole('alert').filter({ hasText: 'Sintel could not be loaded' });
  await expect(message).toBeVisible();
  await expect(projectName(page)).toContainText('Low Light Ferry');
  await page.unroute('**/demos/sintel.json');
  await message.getByRole('button', { name: 'Try again' }).click();
  await expect(projectName(page)).toContainText('Sintel');
  // The browser itself remarks on the answer that was made up here.
  problems.splice(0, problems.length, ...problems.filter((text) => !text.includes('404')));
});

test('a film to try that arrives late is offered, and replaces nothing', async ({ page }) => {
  await open(page);
  await panel(page, 'Film');
  let arrive = () => {};
  const isLate = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  await page.route('**/demos/sintel.json', async (route) => {
    await isLate;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Sintel', exact: true }).click();
  await importFile(page, 'six-colors.webm');
  await expectImported(page, 'six-colors.webm');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await expect(dialog).toBeVisible();
  const answer = page.waitForResponse('**/demos/sintel.json');
  arrive();
  await (await answer).finished();
  await expect(page.getByText('Sintel has arrived.')).toBeAttached();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(projectName(page)).toContainText('Six Colors');
  await page.getByRole('button', { name: 'Open it' }).click();
  await expect(projectName(page)).toContainText('Sintel');
});

test('a frame that is asked for shows on the poster, and moves no other picture', async ({
  page,
}) => {
  await open(page);
  await panel(page, 'Film');
  const pictures = () =>
    page
      .locator('.poster [data-layer="art"] image')
      .evaluateAll((all) => [...new Set(all.map((image) => image.getAttribute('href')))]);
  const own = page.locator('.marked img');
  const words = page.locator('.moment-words');
  const use = page.getByRole('radiogroup', { name: 'On the poster' });
  const film = page.getByRole('slider', { name: 'Marked frame' });

  // Three pictures that melt into each other. One of them is marked from the beginning.
  await page.getByRole('button', { name: 'Sintel', exact: true }).click();
  await expect(projectName(page)).toContainText('Sintel');
  await expect.poll(async () => (await pictures()).length).toBe(3);
  await expect(words).toHaveText(/in the poster$/);
  const usual = await pictures();
  expect(usual).toContain(await own.getAttribute('src'));

  // The next frame that is only read for its colors.
  await film.focus();
  await expect(async () => {
    await page.keyboard.press('ArrowRight');
    await expect(words).toHaveText(/only its colors$/, { timeout: 200 });
  }).toPass();
  await frameOptions(page);
  await expect(page.getByText('Only the colors of this frame are used.')).toBeVisible();
  const wanted = await own.getAttribute('src');
  await use.getByRole('radio', { name: 'Use', exact: true }).click();
  await expect(words).toHaveText(/in the poster$/);
  const next = await pictures();
  expect(next).toHaveLength(3);
  expect(next).toContain(wanted);
  expect(next.filter((href) => usual.includes(href))).toHaveLength(2);
  await page.keyboard.press('Escape');
  await expect(use).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(pictures).toEqual(usual);

  // One picture alone, which gives way to the one that is asked for.
  await page.getByRole('button', { name: 'Big Buck Bunny', exact: true }).click();
  await expect(projectName(page)).toContainText('Big Buck Bunny');
  await expect.poll(async () => (await pictures()).length).toBe(1);
  await film.focus();
  for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowLeft');
  const other = await own.getAttribute('src');
  expect(await pictures()).not.toContain(other);
  await page.getByRole('button', { name: 'Use frame' }).first().click();
  await expect.poll(pictures).toEqual([other]);
});
