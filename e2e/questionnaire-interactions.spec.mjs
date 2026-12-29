import { expect, test } from '@playwright/test';

const home = '/the-community-lab/';
const questionnaire = `${home}questionnaire/`;

async function expectUsableTarget(locator) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(24);
  expect(box.height).toBeGreaterThanOrEqual(44);
  return box;
}

async function settledFill(control) {
  return control.evaluate(async el => {
    await Promise.all(el.getAnimations().map(animation => animation.finished));
    return getComputedStyle(el).backgroundColor;
  });
}

test('all navigation destinations stay reachable around the header breakpoints', async ({ page }) => {
  for (const [url, linkCount] of [[home, 4], [questionnaire, 3]]) {
    await page.goto(url);
    for (const width of [440, 630, 631, 760, 761, 1280]) {
      await page.setViewportSize({ width, height: 956 });
      const links = page.locator('.site-header nav a');
      await expect(links).toHaveCount(linkCount);
      for (const link of await links.all()) {
        const box = await expectUsableTarget(link);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
  await page.setViewportSize({ width: 440, height: 956 });
  await page.goto(home);
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '双季测试' }).click();
  await expect(page).toHaveURL(/#experiments$/);
  await page.locator('.season-pilot').first().click();
  await expect(page.getByRole('radiogroup')).toBeVisible();
});

test('desktop option and navigation feedback keeps control geometry fixed', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.hasTouch, 'Mouse hover and press use the desktop pointer.');
  await page.setViewportSize({ width: 1280, height: 956 });
  await page.goto(`${questionnaire}?season=2`);
  const nav = page.getByRole('link', { name: '返回首页' });
  const choice = page.getByRole('radio').first();
  const next = page.getByRole('button', { name: '确认，继续' });

  await expect(next).toBeDisabled();
  const disabledFill = await next.evaluate(el => getComputedStyle(el).backgroundColor);
  await next.hover();
  await expect(next).toHaveCSS('background-color', disabledFill);

  // Press both the unselected and selected option, which have separate hover styles.
  for (const control of [nav, choice, choice]) {
    await page.mouse.move(0, 0);
    const restingBounds = await expectUsableTarget(control);
    const restingFill = await settledFill(control);
    await control.hover();
    await expect(control).not.toHaveCSS('background-color', restingFill);
    const hoverFill = await settledFill(control);
    expect(await control.boundingBox()).toEqual(restingBounds);
    await page.mouse.down();
    await expect(control).not.toHaveCSS('background-color', hoverFill);
    expect(await control.boundingBox()).toEqual(restingBounds);
    if (control === nav) await page.mouse.move(0, 0); // Release without navigating away.
    await page.mouse.up();
  }
  await expect(choice).toHaveAttribute('aria-checked', 'true');
  await expect(next).toBeEnabled();
  await expect(page.locator('#full-progress')).toHaveAttribute('value', '1');
});

test('selection and resume keep feedback readable with reduced motion', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 440, height: 956 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(questionnaire);
  const activate = control => testInfo.project.use.hasTouch ? control.tap() : control.click();
  const season = page.locator('[data-start-season="2"]');
  await activate(season);

  const choice = page.getByRole('radio').first();
  const next = page.getByRole('button', { name: '确认，继续' });
  const previous = page.getByRole('button', { name: '上一题' });
  const pause = page.getByRole('button', { name: '暂停 / 返回选择' });
  const indicator = choice.locator('.full-choice-indicator');
  await expect(previous).toBeDisabled();
  await expect(next).toBeDisabled();
  await expect(choice).toHaveCSS('transition-duration', '0s');
  await expect(pause).toHaveCSS('transition-duration', '0s');
  const indicatorFill = await indicator.evaluate(el => getComputedStyle(el).backgroundColor);

  await expect(page.locator('#full-ko')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(choice).toBeFocused();
  await expect(choice).toHaveCSS('outline-style', 'solid');
  const choiceBounds = await choice.boundingBox();
  if (testInfo.project.use.hasTouch) {
    const touch = await page.context().newCDPSession(page);
    const restingFill = await settledFill(choice);
    const { x, y, width, height } = choiceBounds;
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: x + width / 2, y: y + height / 2 }],
    });
    await expect(choice).not.toHaveCSS('background-color', restingFill);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await expect(choice).toHaveCSS('background-color', restingFill);
    await expect(choice).toHaveAttribute('aria-checked', 'false');
    await expect(next).toBeDisabled();
    await touch.detach();
  }
  await activate(choice);
  await expect(choice).toHaveAttribute('aria-checked', 'true');
  await expect(indicator).toHaveAttribute('aria-hidden', 'true');
  await expect(indicator).not.toHaveCSS('background-color', indicatorFill);
  expect(await choice.boundingBox()).toEqual(choiceBounds);
  await expect(page.locator('#full-progress')).toHaveAttribute('value', '1');

  for (const control of [next, pause, page.locator('#full-save')]) await expectUsableTarget(control);
  await activate(next);
  await expect(page.locator('#full-position')).toContainText('第 02 / 37 题');
  await expect(page.locator('#full-ko')).toBeFocused();
  await activate(previous);
  await expect(choice).toHaveAttribute('aria-checked', 'true');
  await activate(pause);
  await expect(season).toContainText('1 / 37');
  await activate(season);
  await expect(choice).toHaveAttribute('aria-checked', 'true');
});
