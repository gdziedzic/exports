import { test, expect } from '@playwright/test';

const READY = 'html[data-app-ready="true"]';

async function openTool(page, id) {
  await page.goto('/');
  await page.waitForSelector(READY, { timeout: 15000 });
  await page.evaluate(async (toolId) => {
    const [ui, state] = await Promise.all([import('/core/ui.js'), import('/core/state.js')]);
    await ui.openTool(toolId, state.context);
  }, id);
}

test.describe('shared components in real tools', () => {
  test('tool-tabs switches panels (curl-builder)', async ({ page }) => {
    await openTool(page, 'curl-builder');
    await expect(page.locator('#headers-tab')).toBeVisible();
    await page.locator('#request-tabs [data-value="auth"]').click();
    await expect(page.locator('#auth-tab')).toBeVisible();
    await expect(page.locator('#headers-tab')).toBeHidden();
    await page.locator('#request-tabs [data-value="auth"]').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#body-tab')).toBeVisible();
  });

  test('tool-radio-group drives base64 mode', async ({ page }) => {
    await openTool(page, 'base64-tool');
    await page.locator('#mode [value="decode"]').check({ force: true });
    expect(await page.evaluate(() => document.querySelector('#mode').value)).toBe('decode');
    await page.locator('#mode [value="encode"]').check({ force: true });
    expect(await page.evaluate(() => document.querySelector('#mode').value)).toBe('encode');
  });

  test('tool-dialog opens modally and closes on Escape (http-mock-api)', async ({ page }) => {
    await openTool(page, 'http-mock-api');
    await page.evaluate(() => document.querySelector('#code-modal').open());
    await expect(page.locator('#code-modal dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#code-modal dialog')).toBeHidden();
  });

  test('tool-checkbox in sql-formatter is a switch and toggles', async ({ page }) => {
    await openTool(page, 'sql-formatter');
    const first = page.locator('tool-checkbox[switch]').first();
    await expect(first).toBeVisible();
    const before = await first.evaluate(el => el.checked);
    await first.locator('input').evaluate(el => el.click());
    expect(await first.evaluate(el => el.checked)).toBe(!before);
  });
});
