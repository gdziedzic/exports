import { test, expect } from '@playwright/test';

const READY = 'html[data-app-ready="true"]';

test.describe('DevChef - shared controls and tool loading', () => {
  test('every tool opens without runtime errors', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));

    await page.goto('/');
    await page.waitForSelector(READY, { timeout: 15000 });

    const ids = await page.evaluate(() => window.ToolRegistry.all().map((tool) => tool.id));
    expect(ids.length).toBeGreaterThan(20);

    for (const id of ids) {
      const failure = await page.evaluate(async (toolId) => {
        const [ui, state] = await Promise.all([import('/core/ui.js'), import('/core/state.js')]);
        try {
          ui.openTool(toolId, state.context);
          return null;
        } catch (error) {
          return String(error);
        }
      }, id);
      expect(failure, `opening ${id}`).toBeNull();
      await page.waitForTimeout(50);
    }

    expect(errors).toEqual([]);
  });

  test('buttons keep their data attributes when clicked (shared controls bridge)', async ({ page }) => {
    await page.goto('/?tool=quick-calc');
    await page.waitForSelector(READY, { timeout: 15000 });

    const operator = page.locator('.quick-btn').first();
    const op = await operator.getAttribute('data-op');
    expect(op).toBeTruthy();

    await operator.click();

    const field = page.locator('#calc-input').locator('textarea, input').first();
    await expect(field).toHaveValue(new RegExp(op.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    expect(await field.inputValue()).not.toContain('undefined');
  });

  test('first visit does not reload the page and installs the service worker', async ({ page }) => {
    // Same-document pushState changes don't fire "load"; a reload does.
    let loads = 0;
    page.on('load', () => { loads += 1; });

    await page.goto('/');
    await page.waitForSelector(READY, { timeout: 15000 });

    const active = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      return Boolean(registration.active);
    });
    expect(active).toBe(true);

    // Give a (buggy) controllerchange reload time to happen
    await page.waitForTimeout(1500);
    expect(loads).toBe(1);
  });

  test('ignores unknown PWA shortcut actions and removes ?action from the URL', async ({ page }) => {
    await page.goto('/?action=insights');
    await page.waitForSelector(READY, { timeout: 15000 });

    await expect(page.locator('.insights-dialog')).toBeVisible();
    expect(new URL(page.url()).searchParams.has('action')).toBe(false);
  });
});
