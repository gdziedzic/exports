import { test, expect } from '@playwright/test';

const READY = 'html[data-app-ready="true"]';
// header.payload.signature for {"alg":"HS256"} / {"sub":"1234567890","name":"Greg"}
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkdyZWcifQ.c2ln';

async function openTool(page, id) {
  await page.goto('/');
  await page.waitForSelector(READY, { timeout: 15000 });
  await page.evaluate(async (toolId) => {
    const [ui, state] = await Promise.all([import('/core/ui.js'), import('/core/state.js')]);
    await ui.openTool(toolId, state.context);
  }, id);
}

test.describe('tool UX layer', () => {
  test('main input is focused on open (paste immediately)', async ({ page }) => {
    for (const id of ['jwt-decoder', 'diff-checker', 'json-formatter', 'base64-tool']) {
      await openTool(page, id);
      const inWorkspace = await page.evaluate(() => {
        const a = document.activeElement;
        return !!a && document.querySelector('#workspace').contains(a) && /TEXTAREA|INPUT/.test(a.tagName);
      });
      expect(inWorkspace, id).toBe(true);
    }
  });

  test('live mode: pasting a JWT decodes without clicking', async ({ page }) => {
    await openTool(page, 'jwt-decoder');
    await page.keyboard.insertText(JWT);
    await expect.poll(() => page.evaluate(() => document.querySelector('#payload-output')?.value ?? ''), { timeout: 3000 }).toMatch(/Greg/);
  });

  test('Ctrl+Enter runs the primary action', async ({ page }) => {
    await openTool(page, 'uuid-generator');
    const before = await page.evaluate(() => [...document.querySelectorAll('#workspace textarea')].map(t => t.value).join('|'));
    await page.keyboard.press('Control+Enter');
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => [...document.querySelectorAll('#workspace textarea')].map(t => t.value).join('|'));
    expect(after).not.toBe(before);
  });
});
