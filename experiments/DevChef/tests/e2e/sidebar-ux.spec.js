import { test, expect } from '@playwright/test';

async function boot(page) {
  await page.goto('/');
  await page.waitForSelector('html[data-app-ready="true"]');
}
const sidebarWidth = page => page.evaluate(() => document.getElementById('sidebar').getBoundingClientRect().width);

test.describe('sidebar UX', () => {
  test('pinned controls explain what, why and how', async ({ page }) => {
    await boot(page);
    await page.locator('#theme-toggle').hover();
    const card = page.locator('#sidebar-hint');
    await expect(card).toBeVisible();
    await expect(card).toContainText('What:');
    await expect(card).toContainText('Why:');
    await expect(card).toContainText('How:');
  });

  test('every pinned header button has a hint', async ({ page }) => {
    await boot(page);
    const missing = await page.evaluate(async () => {
      const { findHint } = await import('/core/sidebar-ux.js');
      return [...document.querySelectorAll('#sidebar .header-actions button, #sidebar .header-content > button')]
        .filter(b => !findHint(b)).map(b => b.id || b.textContent);
    });
    expect(missing).toEqual([]);
  });

  test('tool names are never truncated, with or without a search', async ({ page }) => {
    await boot(page);
    const truncated = () => page.evaluate(() => [...document.querySelectorAll('#tool-list .tool-name')]
      .filter(n => n.scrollWidth > n.clientWidth + 1 || n.getBoundingClientRect().height === 0)
      .map(n => n.textContent.trim()));
    expect(await truncated()).toEqual([]);
    await page.fill('#tool-search', 'json');
    await expect(page.locator('#tool-list .tool-item').first()).toBeVisible();
    expect(await truncated()).toEqual([]);
    await page.fill('#tool-search', '');
    await page.locator('body').click({ position: { x: 700, y: 5 } });
    await page.evaluate(() => document.body.classList.add('deep-focus'));
    expect(await truncated()).toEqual([]);
  });

  test('sidebar resizes by keyboard, persists, and resets', async ({ page }) => {
    await boot(page);
    await expect.poll(() => sidebarWidth(page)).toBeCloseTo(300, 0);
    const before = 300;
    await page.locator('#sidebar-resizer').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => sidebarWidth(page)).toBeCloseTo(before + 50, 0);
    await page.reload();
    await page.waitForSelector('html[data-app-ready="true"]');
    await expect.poll(() => sidebarWidth(page)).toBeCloseTo(before + 50, 0);
    await page.locator('#sidebar-resizer').dblclick();
    await expect.poll(() => sidebarWidth(page)).toBeCloseTo(300, 0);
  });

  test('sidebar resizes by dragging and respects limits', async ({ page }) => {
    await boot(page);
    const box = await page.locator('#sidebar-resizer').boundingBox();
    await page.mouse.move(box.x + 3, 300);
    await page.mouse.down();
    await page.mouse.move(box.x + 900, 300, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => sidebarWidth(page)).toBeLessThanOrEqual(520);
    await expect.poll(() => sidebarWidth(page)).toBeGreaterThan(400);
  });

  test('sidebar hides and shows from the button, edge arrow and Ctrl+\\', async ({ page }) => {
    await boot(page);
    await page.click('#sidebar-toggle-btn');
    await expect(page.locator('#sidebar')).toBeHidden();
    await page.click('#sidebar-reveal');
    await expect(page.locator('#sidebar')).toBeVisible();
    await page.keyboard.press('Control+\\');
    await expect(page.locator('#sidebar')).toBeHidden();
    await page.reload();
    await page.waitForSelector('html[data-app-ready="true"]');
    await expect(page.locator('#sidebar')).toBeHidden(); // persisted
    await page.evaluate(() => document.activeElement?.blur()); // autofocus may hold a tool field
    await page.keyboard.press('/');
    await expect(page.locator('#sidebar')).toBeVisible(); // search reveals it
  });

  test('advanced options start collapsed, keep critical controls visible, and remember state', async ({ page }) => {
    await boot(page);
    await page.goto('/?tool=curl-builder');
    await page.waitForSelector('#workspace .tool-container');
    const more = page.locator('details.tool-advanced', { hasText: 'More scenarios' });
    await expect(more).toHaveJSProperty('open', false);
    await expect(page.locator('#request-tabs')).toBeVisible();
    await expect(page.locator('#workspace').getByText('GET Request')).toBeVisible();
    await more.locator('summary').click();
    await expect(more).toHaveJSProperty('open', true);
    await page.goto('/?tool=curl-builder');
    await page.waitForSelector('#workspace .tool-container');
    await expect(page.locator('details.tool-advanced', { hasText: 'More scenarios' })).toHaveJSProperty('open', true);
  });
});
