import { expect, test } from '@playwright/test';
import { freshApp, pasteSource } from './helpers';

const DEVICES = [
  ['Traffic_Lights', 'lights', 'mov ax, 249h\nout 4, ax', '0000001001001001'],
  ['LED_Display', 'led', 'mov ax, -5678\nout 199, ax', '-5678'],
  ['Printer', 'printer', "mov al, 'H'\nout 130, al", 'H'],
  ['Thermometer', 'thermo', 'mov al, 1\nout 127, al', 'heater on'],
  ['Simple', 'simple', 'mov al, 42\nout 110, al', 'port 110'],
] as const;

for (const [name, win, code, expected] of DEVICES) {
  test(`#start=${name}.exe# opens the device in front and shows port output`, async ({ page }) => {
    await freshApp(page);
    await pasteSource(page, `#start=${name}.exe#\norg 100h\n${code}\nret`);
    await page.getByRole('button', { name: 'emulate', exact: true }).click();
    const device = page.locator(`[data-win=${win}]`);
    await expect(device).toBeVisible();
    const inFront = await device.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + 8, r.y + r.height / 2));
    });
    expect(inFront).toBe(true);
    await page.locator('[data-win=emulator]').getByRole('button', { name: /^run$/i }).click();
    await expect(device).toContainText(expected);
  });
}
