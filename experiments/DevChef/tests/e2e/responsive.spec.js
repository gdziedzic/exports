import { test, expect } from '@playwright/test';
import fs from 'node:fs';

const tools = JSON.parse(fs.readFileSync(new URL('../../tools/index.json', import.meta.url), 'utf8')).map((t) => t.id);
const WIDTHS = [390, 768, 1280];

for (const width of WIDTHS) {
  test.describe(`layout at ${width}px`, () => {
    test.use({ viewport: { width, height: 860 } });

    test('no tool scrolls the page sideways', async ({ page }) => {
      test.setTimeout(180_000);
      const offenders = [];
      for (const id of tools) {
        await page.goto(`/?tool=${id}`);
        await page.waitForSelector('html[data-app-ready="true"]');
        await page.waitForSelector('#workspace .tool-container, #workspace [class]');
        await page.waitForTimeout(250);
        const over = await page.evaluate(() => {
          const root = document.documentElement;
          const ws = document.querySelector('#workspace');
          return { page: root.scrollWidth - root.clientWidth, workspace: ws.scrollWidth - ws.clientWidth };
        });
        if (over.page > 1 || over.workspace > 1) offenders.push(`${id}: page ${over.page}px, workspace ${over.workspace}px`);
      }
      expect(offenders, offenders.join('\n')).toEqual([]);
    });

    test('workspace has equal left and right margins', async ({ page }) => {
      await page.goto('/?tool=json-formatter');
      await page.waitForSelector('html[data-app-ready="true"]');
      const m = await page.evaluate(() => {
        const ws = document.querySelector('#workspace').getBoundingClientRect();
        const c = document.querySelector('#workspace .tool-container').getBoundingClientRect();
        return { left: c.left - ws.left, right: ws.right - c.right };
      });
      expect(Math.abs(m.left - m.right)).toBeLessThanOrEqual(2);
    });
  });
}

test.describe('sidebar drawer on narrow screens', () => {
  test.use({ viewport: { width: 390, height: 800 } });

  test('is closed by default, opens from the menu button and closes on tool pick', async ({ page }) => {
    await page.goto('/?tool=json-formatter');
    await page.waitForSelector('html[data-app-ready="true"]');
    await expect(page.locator('#sidebar')).toBeHidden();
    const ws = await page.locator('#workspace').boundingBox();
    expect(ws.width).toBeGreaterThanOrEqual(380);

    await page.click('#sidebar-reveal');
    await expect(page.locator('#sidebar')).toBeVisible();
    const sb = await page.locator('#sidebar').boundingBox();
    expect(sb.width).toBeLessThanOrEqual(341);

    await page.locator('#tool-list .tool-item', { hasText: 'Base64' }).first().click();
    await expect(page.locator('#sidebar')).toBeHidden();
  });

  test('backdrop and Escape close the drawer', async ({ page }) => {
    await page.goto('/?tool=json-formatter');
    await page.waitForSelector('html[data-app-ready="true"]');
    await page.click('#sidebar-reveal');
    await expect(page.locator('#sidebar')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#sidebar')).toBeHidden();
    await page.click('#sidebar-reveal');
    await page.mouse.click(385, 400);
    await expect(page.locator('#sidebar')).toBeHidden();
  });
});

test.describe('sidebar on wide screens', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test('stays docked and the menu button is not shown', async ({ page }) => {
    await page.goto('/?tool=json-formatter');
    await page.waitForSelector('html[data-app-ready="true"]');
    await expect(page.locator('#sidebar')).toBeVisible();
    await expect(page.locator('#sidebar-reveal')).toBeHidden();
  });
});
