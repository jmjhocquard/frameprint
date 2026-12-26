import {
  allow,
  chooseArtwork,
  chooseFormat,
  expect,
  FOLLOWS_SCROLL,
  idle,
  open,
  outline,
  panel,
  projectName,
  storedSetting,
  test,
} from './support.ts';

const look = (page: Parameters<typeof open>[0], name: string) =>
  page.getByRole('button', { name: new RegExp(`^${name}`) });
const art = (page: Parameters<typeof open>[0]) =>
  page.locator('.poster [data-layer="art"]').evaluate((element) => element.innerHTML);

test.describe('the library of looks', () => {
  test('finds a look by its name, its kind and its star', async ({ page, problems }) => {
    allow(problems, FOLLOWS_SCROLL);
    await open(page);
    await panel(page, 'Looks');
    await page.getByLabel('Search looks').fill('rings');
    await expect(look(page, 'Growth Rings')).toBeVisible();
    await expect(look(page, 'Sediment')).toHaveCount(0);
    await page.getByLabel('Search looks').fill('nothing like this');
    await expect(page.getByText('No look fits.')).toBeVisible();
    await page.getByLabel('Search looks').fill('');

    const kind = page.getByRole('combobox', { name: 'Kind of look' });
    const choose = async (name: string) => {
      await kind.click();
      await page.getByRole('option', { name, exact: true }).click();
      await expect(kind).toHaveText(name);
    };
    await choose('Favorites');
    await expect(page.getByText('Mark a look with its star')).toBeVisible();
    await choose('Type');
    await expect(look(page, 'Marquee')).toBeVisible();
    await expect(look(page, 'Growth Rings')).toHaveCount(0);
    const star = page.getByRole('button', { name: 'Mark Marquee as a favorite' });
    await star.focus();
    await star.press('Enter');
    await expect(star).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => storedSetting(page, 'favorite-looks')).toEqual(['marquee']);

    await page.reload();
    await idle(page);
    await panel(page, 'Looks');
    await choose('Favorites');
    await expect(look(page, 'Marquee')).toBeVisible();
    await expect(look(page, 'Sediment')).toHaveCount(0);
  });

  test.describe('on a sharp screen', () => {
    test.use({ deviceScaleFactor: 2 });
    test('begins with its picture, however many pixels that has', async ({ page }) => {
      await open(page);
      await panel(page, 'Looks');
      const first = page.locator('.look').first();
      await expect(first.locator('.thumb[data-drawn]')).toBeVisible();
      const [all, picture, name] = await Promise.all(
        [first, first.locator('.thumb'), first.locator('.look-name')].map((e) => e.boundingBox()),
      );
      if (!all || !picture || !name) throw new Error('No look');
      expect(Math.abs(picture.y - all.y)).toBeLessThanOrEqual(2);
      expect(name.y - picture.y - picture.height).toBeLessThanOrEqual(8);
    });
  });

  test('tries a look on the poster, and keeps it only after a click', async ({ page }) => {
    await open(page);
    await panel(page, 'Looks');
    const before = await art(page);
    const undo = page.locator('.toolbar').getByRole('button', { name: /^Undo/ });
    await look(page, 'Growth Rings').hover();
    await expect(page.getByText('Trying Growth Rings')).toBeVisible();
    expect(await art(page)).not.toBe(before);
    await expect(undo).toBeDisabled();
    await projectName(page).hover();
    await expect(page.getByText('Trying Growth Rings')).toHaveCount(0);
    expect(await art(page)).toBe(before);

    // The keyboard rests on a look by its focus.
    await page.getByRole('button', { name: 'Mark Sediment as a favorite' }).focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('.trial-tag')).toHaveText(/^Trying /);
    await page.keyboard.press('Enter');
    await expect(page.locator('.trial-tag')).toHaveCount(0);
    await expect(undo).toBeEnabled();
    expect(await art(page)).not.toBe(before);
  });

  test('goes from one look to the next without the own poster in between', async ({ page }) => {
    await open(page);
    await panel(page, 'Looks');
    const tag = page.locator('.trial-tag');
    const places = [];
    for (const name of ['Sediment', 'Midnight Screening']) {
      const box = await look(page, name).boundingBox();
      if (!box) throw new Error(`No ${name}`);
      places.push([box.x + box.width / 2, box.y + 40] as const);
    }
    const [first, second] = places as [readonly [number, number], readonly [number, number]];
    await page.mouse.move(...first);
    await expect(tag).toHaveText('Trying Sediment');
    await page.evaluate(() => {
      const seen: string[] = [];
      Object.assign(window, { seen });
      new MutationObserver(() =>
        seen.push(document.querySelector('.trial-tag')?.textContent ?? 'none'),
      ).observe(document.querySelector('.stage') as Element, {
        ...{ subtree: true, childList: true, characterData: true },
      });
    });
    await page.mouse.move(...second);
    await expect(tag).toHaveText('Trying Midnight Screening');
    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
    expect(seen).not.toContain('none');
    await projectName(page).hover();
    await expect(tag).toHaveCount(0);
  });

  test('forgets a look that is on its way when the pointer goes back or the look away', async ({
    page,
  }) => {
    await open(page);
    await panel(page, 'Looks');
    const tag = page.locator('.trial-tag');
    await expect(look(page, 'Lab Report')).toBeVisible();
    let release = () => {};
    const isReleased = new Promise<void>((done) => {
      release = done;
    });
    await look(page, 'Growth Rings').hover();
    await expect(tag).toHaveText('Trying Growth Rings');
    await page.route(/\/fonts\//, async (route) => {
      await isReleased;
      await route.continue();
    });
    const asked = page.waitForRequest(/\/fonts\//);
    await look(page, 'Lab Report').hover();
    await asked;
    await look(page, 'Growth Rings').hover();
    // Longer than a pointer has to rest for a trial.
    await page.waitForTimeout(400);
    const arrived = page.waitForResponse(/\/fonts\//);
    release();
    await arrived;
    await page.waitForTimeout(400);
    await expect(tag).toHaveText('Trying Growth Rings');
    await projectName(page).hover();
    await expect(tag).toHaveCount(0);

    await look(page, 'Midnight Screening').hover();
    await page.getByLabel('Search looks').fill('nothing has this name');
    await page.waitForTimeout(600);
    await expect(tag).toHaveCount(0);
  });

  test('says so when the fonts of a look take long', async ({ page }) => {
    await open(page);
    await panel(page, 'Looks');
    await expect(look(page, 'Lab Report')).toBeVisible();
    let release = () => {};
    const isReleased = new Promise<void>((done) => {
      release = done;
    });
    await page.route(/\/fonts\//, async (route) => {
      await isReleased;
      await route.continue();
    });
    const wait = page.getByText('Loading the fonts…');
    await expect(wait).toHaveCount(0);
    await look(page, 'Lab Report').click();
    await expect(wait).toBeVisible();
    release();
    await expect(wait).toHaveCount(0);
    await idle(page);
  });

  test('ends a trial with its look, and does not try again what was just applied', async ({
    page,
    problems,
  }) => {
    allow(problems, FOLLOWS_SCROLL);
    await open(page);
    await panel(page, 'Looks');
    const before = await art(page);
    const search = page.getByLabel('Search looks');
    const tag = page.locator('.trial-tag');
    await search.focus();
    await look(page, 'Growth Rings').hover();
    await expect(tag).toHaveText('Trying Growth Rings');
    // The look goes away under the pointer, which does not move.
    await page.keyboard.type('midnight');
    await expect(look(page, 'Growth Rings')).toHaveCount(0);
    await expect(tag).toHaveCount(0);
    expect(await art(page)).toBe(before);

    await look(page, 'Midnight Screening').click();
    await expect.poll(() => art(page)).not.toBe(before);
    const box = await look(page, 'Midnight Screening').boundingBox();
    if (!box) throw new Error('The look is not there.');
    await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height / 2 + 3);
    // Longer than a pointer has to rest for a trial.
    await page.waitForTimeout(600);
    await expect(tag).toHaveCount(0);
  });

  test('keeps the keyboard in the panel when a favorite is let go', async ({ page }) => {
    await open(page);
    await panel(page, 'Looks');
    for (const name of ['Marquee', 'Sediment']) {
      await page.getByRole('button', { name: `Mark ${name} as a favorite` }).press('Enter');
    }
    const kind = page.getByRole('combobox', { name: 'Kind of look' });
    await kind.click();
    await page.getByRole('option', { name: 'Favorites', exact: true }).click();
    // With real keys, because the focus only moves for those who use them.
    await page.locator('.look').first().focus();
    for (const left of [1, 0]) {
      await page.keyboard.press('Tab');
      await expect(page.locator('.look-star').first()).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('.look-star')).toHaveCount(left);
      expect(await page.evaluate(() => !!document.activeElement?.closest('.panel'))).toBe(true);
    }
  });

  test('compares with the design from before the look, and not with other work', async ({
    page,
  }) => {
    await open(page);
    await panel(page, 'Looks');
    const [before, title] = [await art(page), await outline(page, 'title')];
    const compare = page.getByRole('button', { name: 'Before', exact: true });
    await expect(compare).toBeDisabled();
    await look(page, 'Midnight Screening').click();
    await projectName(page).hover();
    await expect(page.locator('.trial-tag')).toHaveCount(0);
    const after = await art(page);
    expect(after).not.toBe(before);
    await compare.click();
    await expect(page.locator('.trial-tag')).toHaveText('Before');
    // That the project is saved meanwhile does not end it.
    await expect(page.getByText('Saved in this browser')).toBeVisible();
    await expect(page.locator('.trial-tag')).toHaveText('Before');
    expect(await art(page)).toBe(before);
    expect(await outline(page, 'title')).toBe(title);
    await compare.click();
    await expect(page.locator('.trial-tag')).toHaveCount(0);
    expect(await art(page)).toBe(after);

    // Any change ends it, so that nobody edits a poster that they do not see.
    await compare.click();
    await expect(page.locator('.trial-tag')).toBeVisible();
    await chooseFormat(page, 'Square');
    await expect(page.locator('.trial-tag')).toHaveCount(0);
    await panel(page, 'Looks');
    await expect(compare).toBeEnabled();
  });

  test('marks the look that the poster has, and says once it was changed', async ({ page }) => {
    await open(page);
    await panel(page, 'Looks');
    const current = page.locator('.look[aria-current]');
    await look(page, 'Midnight Screening').click();
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAccessibleName(/^Midnight Screening Every/);
    // What a look leaves alone does not count as a change.
    await chooseFormat(page, 'Square');
    await panel(page, 'Looks');
    await expect(current).toHaveAccessibleName(/^Midnight Screening Every/);
    await chooseArtwork(page, 'Single frame');
    await panel(page, 'Looks');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAccessibleName(/^Midnight Screening changed/);
    await page.getByRole('button', { name: 'Undo artwork' }).click();
    await expect(current).toHaveAccessibleName(/^Midnight Screening Every/);
    await look(page, 'Growth Rings').click();
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAccessibleName(/^Growth Rings/);
  });

  test('takes over only the parts of a look that were asked for', async ({ page, problems }) => {
    allow(problems, FOLLOWS_SCROLL);
    await open(page);
    await panel(page, 'Looks');
    const [before, title] = [await art(page), await outline(page, 'title')];
    await page.getByRole('button', { name: 'Whole design' }).click();
    for (const part of ['Artwork', 'Colors', 'Layout']) {
      await page.getByRole('menuitemcheckbox', { name: part }).click();
    }
    await expect(page.getByRole('menuitemcheckbox', { name: 'Type' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Only type' })).toBeVisible();
    await look(page, 'Marquee').click();
    await expect.poll(() => outline(page, 'title')).not.toBe(title);
    await projectName(page).hover();
    expect(await art(page)).toBe(before);
  });

  test('offers the best pictures of the film for an artwork with one picture', async ({ page }) => {
    await open(page);
    await panel(page, 'Looks');
    await chooseArtwork(page, 'Single frame');
    const pictures = page.getByRole('button', { name: /^Picture at \d/ });
    await expect(pictures).toHaveCount(6);
    await expect(page.locator('.picture-option[aria-pressed="true"]')).toHaveCount(1);
    const other = page.locator('.picture-option[aria-pressed="false"]').first();
    const [name, before] = [await other.getAttribute('aria-label'), await art(page)];
    await other.click();
    await expect(page.getByRole('button', { name: name as string })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect.poll(() => art(page)).not.toBe(before);
    await page.getByRole('button', { name: 'Undo picture' }).click();
    await expect.poll(() => art(page)).toBe(before);
  });
});
