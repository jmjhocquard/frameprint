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
