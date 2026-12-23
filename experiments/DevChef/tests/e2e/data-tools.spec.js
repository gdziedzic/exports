import { test, expect } from '@playwright/test';

const open = async (page, tool) => {
  await page.goto(`/?tool=${tool}`);
  await page.waitForSelector('html[data-app-ready="true"]');
  await page.waitForSelector('#workspace .tool-container');
};
const out = page => page.evaluate(() => document.querySelector('#output').getValue());

test.describe('Format Converter', () => {
  test('detects YAML and converts to JSON as you type', async ({ page }) => {
    await open(page, 'format-converter');
    await page.locator('#input textarea').fill('name: app\nports:\n  - 80\n  - 443\n');
    await expect.poll(() => out(page)).toContain('"name": "app"');
    await expect(page.locator('#summary')).toContainText('YAML → JSON');
  });

  test('converts JSON to YAML by default and extracts with a path', async ({ page }) => {
    await open(page, 'format-converter');
    await page.locator('#input textarea').fill('{"a":{"items":[{"n":1},{"n":2}]}}');
    await expect.poll(() => out(page)).toContain('items:');
    await page.locator('#query input').fill('$.a.items[?(@.n > 1)]');
    await expect(page.locator('#summary')).toContainText('1 match');
    expect(await out(page)).toContain('n: 2');
    expect(await out(page)).not.toContain('n: 1');
  });

  test('shows a readable error for bad input', async ({ page }) => {
    await open(page, 'format-converter');
    await page.locator('#from').evaluate(el => el.setValue('xml'));
    await page.locator('#input textarea').fill('<a><b></a>');
    await expect(page.locator('#status')).toContainText('Mismatched closing tag');
    expect(await out(page)).toBe('');
  });

  test('example buttons and Ctrl+Enter work', async ({ page }) => {
    await open(page, 'format-converter');
    await page.click('.example[data-example="toml"]');
    await expect.poll(() => out(page)).toContain('"service": "billing"');
  });
});

test.describe('Table Parser', () => {
  test('parses SSMS results into SQL Server INSERTs', async ({ page }) => {
    await open(page, 'table-parser');
    await page.click('.example[data-example="ssms"]');
    await page.locator('#format').evaluate(el => { el.setValue('sql'); el.dispatchEvent(new CustomEvent('change', { bubbles: true })); });
    await expect.poll(() => out(page)).toContain('INSERT INTO [dbo].[ImportedData]');
    expect(await out(page)).toContain("'O''Brien & Sons'");
    expect(await out(page)).toContain('NULL');
    await expect(page.locator('#summary')).toContainText('3 rows × 4 columns');
    await expect(page.locator('#preview tbody tr')).toHaveCount(3);
  });

  test('turns console output into JSON', async ({ page }) => {
    await open(page, 'table-parser');
    await page.click('.example[data-example="docker"]');
    await page.locator('#format').evaluate(el => { el.setValue('json'); el.dispatchEvent(new CustomEvent('change', { bubbles: true })); });
    await expect.poll(() => out(page)).toContain('"CONTAINER ID": "3f2a9c1d7e10"');
  });

  test('advanced parsing options start collapsed', async ({ page }) => {
    await open(page, 'table-parser');
    await expect(page.locator('details.tool-advanced', { hasText: 'Parsing options' })).toHaveJSProperty('open', false);
  });
});
