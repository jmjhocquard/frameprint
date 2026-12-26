import {
  allow,
  CELLS,
  chooseArtwork,
  chooseFormat,
  expect,
  expectNear,
  FOLLOWS_SCROLL,
  idle,
  importFilm,
  keepAllMoments,
  marked,
  open,
  openBarcode,
  panel,
  REEL,
  type Rgb,
  readCells,
  save,
  setFrames,
  test,
} from './support.ts';

/** The colors of a film on their way to print: what each step of the work changes. */
test.describe('from film to print', () => {
  test('chooses frames in every way, and goes through the film by scene', async ({ page }) => {
    // Six files are read back, which takes WebKit half a minute on a busy computer.
    test.slow();
    await openBarcode(page);
    await importFilm(page, 'six-colors.mp4');
    await panel(page, 'Film');
    const mode = page.getByRole('combobox', { name: 'How frames are chosen' });
    const choose = async (name: string) => {
      await mode.click();
      await page.getByRole('option', { name: new RegExp(`^${name}`) }).click();
      await expect(mode).toContainText(name);
      await idle(page);
    };
    const expectReel = async (wanted: readonly Rgb[]) => {
      await expect(page.locator(CELLS)).toHaveCount(wanted.length);
      const cells = await readCells(page);
      cells.forEach(({ rgb }, i) => void expectNear(rgb, wanted[i] as Rgb));
    };
    // The film shows six colors, one after the other. With six frames, these ways find all.
    for (const name of ['Evenly in time', 'Every scene', 'Most different']) {
      await choose(name);
      await setFrames(page, 6);
      await expectReel(REEL);
    }
    // This one gathers frames around the cuts, so some scenes get more of them than others.
    await choose('Where it changes');
    await setFrames(page, 12);
    await expect(page.locator(CELLS)).toHaveCount(12);
    const scenes = (await readCells(page)).map(({ rgb }) =>
      REEL.findIndex((color) => color.every((v, i) => Math.abs(v - (rgb[i] as number)) <= 9)),
    );
    expect(scenes).toEqual([...scenes].sort());
    expect(new Set(scenes)).toEqual(new Set([0, 1, 2, 3, 4, 5]));
    await setFrames(page, 6);

    await choose('Evenly in time');
    await marked(page).focus();
    await page.keyboard.press('Home');
    await expect(page.getByText('Scene 1 of 6', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Scene after' }).click();
    await page.getByRole('button', { name: 'Scene after' }).click();
    await expect(page.getByText('Scene 3 of 6', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Only this scene' }).click();
    await idle(page);
    const blue = REEL[2] as Rgb;
    await expectReel([blue, blue, blue, blue, blue, blue]);
    await page.keyboard.press('Control+z');
    await expectReel(REEL);
  });

  test('makes a palette as large as wanted, and saves it', async ({ page }) => {
    await open(page);
    await keepAllMoments(page);
    await importFilm(page, 'six-colors.webm');
    await panel(page, 'Color');
    const colors = page.getByRole('button', { name: /^Color \d+, #/ });
    const count = page.getByRole('textbox', { name: 'Number of colors' });
    for (const wanted of [6, 3]) {
      await count.fill(String(wanted));
      await count.press('Enter');
      await expect(colors).toHaveCount(wanted);
    }
    const hexes = await colors.evaluateAll((all) =>
      all.map((e) => /#[0-9a-f]{6}/i.exec(e.getAttribute('aria-label') ?? '')?.[0].toLowerCase()),
    );
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const pending = page.waitForEvent('download');
    await page
      .getByRole('dialog', { name: 'Export' })
      .getByRole('button', { name: /^CSS/ })
      .click();
    const chunks: Buffer[] = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const css = Buffer.concat(chunks).toString().toLowerCase();
    for (const hex of hexes) expect(css).toContain(hex);
  });

  test('keeps a look of its own, and prints it on a wide sheet', async ({ page, problems }) => {
    allow(problems, FOLLOWS_SCROLL);
    await open(page);
    await panel(page, 'Looks');
    await page.getByRole('button', { name: /^Growth Rings/ }).click();
    await chooseArtwork(page, 'Dial');
    await panel(page, 'Looks');
    const name = page.getByLabel('Keep this design as a preset');
    await name.fill('Late Show');
    await name.press('Enter');
    await expect(page.getByRole('button', { name: /^Late Show/ })).toBeVisible();

    await page.reload();
    await idle(page);
    await panel(page, 'Looks');
    await page.getByRole('button', { name: /^Sediment/ }).click();
    await page.getByRole('button', { name: /^Late Show/ }).click();
    await panel(page, 'Artwork');
    await expect(page.getByRole('radio', { name: 'Dial', exact: true })).toBeChecked();

    await chooseFormat(page, 'A3', true);
    const pdf = (await save(page, 'PDF')).bytes.toString('latin1');
    const [, width, height] = /\/MediaBox\[0 0 ([\d.]+) ([\d.]+)\]/.exec(pdf) ?? [];
    // A3 on its side, in points.
    expect(Number(width)).toBeCloseTo((420 / 25.4) * 72, 0);
    expect(Number(height)).toBeCloseTo((297 / 25.4) * 72, 0);
  });
});
