import {
  expect,
  expectImported,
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
  // Going on with a project begins with what is made of its film.
  await expect(page.getByRole('tabpanel', { name: 'Looks', exact: true })).toBeVisible();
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
