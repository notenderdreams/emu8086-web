import { expect, test } from '@playwright/test';
import { freshApp, pasteSource, ram, reg } from './helpers';

test('both guide programs run and the debugger keyboard shortcuts work', async ({ page }) => {
  await page.goto('/guide/');
  // Read the selectable code text, as a reader copying the highlighted example would.
  const firstProgram = await page.locator('#first-program-source').innerText();
  const textOutputProgram = await page.locator('#text-output-source').innerText();
  await freshApp(page);
  await pasteSource(page, firstProgram);
  await page.keyboard.press('F5');
  await expect(page.locator('[data-win=emulator]')).toBeVisible();
  await page.keyboard.press('F8');
  expect(`${await reg(page, 'AH')}${await reg(page, 'AL')}`).toBe('0002');
  await page.keyboard.press('F8');
  expect(`${await reg(page, 'AH')}${await reg(page, 'AL')}`).toBe('0005');
  await page.keyboard.press('F6');
  expect(`${await reg(page, 'AH')}${await reg(page, 'AL')}`).toBe('0002');

  await pasteSource(page, textOutputProgram);
  await page.keyboard.press('F5');
  await page.keyboard.press('F9');
  await expect(page.locator('[data-win=message]')).toContainText('PROGRAM HAS RETURNED CONTROL');
  const output = await ram(page, 0xb8000, 'Hello from emu8086-web!'.length * 2);
  expect(output.filter((_, index) => index % 2 === 0).map((byte) => String.fromCharCode(byte)).join('')).toBe('Hello from emu8086-web!');
});

test('the noscript message and guide are readable without JavaScript', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: { width: 320, height: 740 } });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('noscript strong')).toBeVisible();
  await page.goto('/guide/');
  const guide = page;
  await expect(guide.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(guide.locator('#first-program-source')).toBeVisible();
  expect(await guide.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await context.close();
});
