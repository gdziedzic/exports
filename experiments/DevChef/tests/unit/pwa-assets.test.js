import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const readJson = (path) => JSON.parse(read(path));

function precacheList() {
  const source = read('sw.js');
  const block = source.match(/const STATIC_FILES = \[([\s\S]*?)\];/);
  expect(block, 'STATIC_FILES array not found in sw.js').toBeTruthy();
  return [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

/** Every module statically reachable from app.js through relative imports. */
function importClosure(entry) {
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = read(file);
    for (const m of source.matchAll(/(?:from|import)\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const target = normalize(join(dirname(file), m[1])).replace(/\\/g, '/');
      if (existsSync(join(root, target))) queue.push(target);
    }
  }
  return [...seen];
}

describe('service worker precache', () => {
  const files = precacheList();

  it('only lists files that exist (a missing file fails the whole install)', () => {
    const missing = files.filter((f) => f !== './' && !existsSync(join(root, f)));
    expect(missing).toEqual([]);
  });

  it('covers every module the app shell imports', () => {
    const missing = importClosure('app.js').filter((f) => !files.includes(f));
    expect(missing).toEqual([]);
  });

  it('keeps its cache version in step with package.json', () => {
    const version = readJson('package.json').version;
    expect(read('sw.js')).toContain(`const CACHE_VERSION = 'devchef-v${version}'`);
  });
});

describe('web app manifest', () => {
  const manifest = readJson('manifest.json');

  it('references only icons and screenshots that exist', () => {
    const assets = [
      ...manifest.icons.map((i) => i.src),
      ...manifest.screenshots.map((s) => s.src),
      ...manifest.shortcuts.flatMap((s) => s.icons.map((i) => i.src))
    ];
    const missing = assets.filter((src) => !existsSync(join(root, src.replace(/^\.?\//, ''))));
    expect(missing).toEqual([]);
  });

  it('uses relative URLs so the app can be hosted from a sub-path', () => {
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    for (const shortcut of manifest.shortcuts) {
      expect(shortcut.url.startsWith('/')).toBe(false);
    }
  });

  it('only points shortcuts at actions the app handles', () => {
    const app = read('app.js');
    for (const shortcut of manifest.shortcuts) {
      const action = new URL(shortcut.url, 'http://x/').searchParams.get('action');
      expect(app).toContain(`'${action}'`);
    }
  });
});

describe('index.html', () => {
  it('only references local files that exist', () => {
    const html = read('index.html');
    const refs = [...html.matchAll(/(?:href|src|content)="([^"#?]+\.(?:css|js|json|png|ico))"/g)].map((m) => m[1]);
    const missing = refs.filter((ref) => !existsSync(join(root, ref.replace(/^\//, ''))));
    expect(missing).toEqual([]);
  });
});

describe('tool registry', () => {
  const index = readJson('tools/index.json');

  it('lists only tool files that exist', () => {
    const missing = index.map((e) => (typeof e === 'string' ? e : e.file)).filter((f) => !existsSync(join(root, 'tools', f)));
    expect(missing).toEqual([]);
  });

  it('keeps registry ids in sync with each tool manifest', () => {
    const mismatched = [];
    for (const entry of index) {
      if (typeof entry === 'string') continue;
      const html = read(`tools/${entry.file}`);
      const m = html.match(/<script type="devchef-manifest">\s*([\s\S]*?)\s*<\/script>/);
      const manifest = m ? JSON.parse(m[1]) : null;
      if (!manifest || manifest.id !== entry.id) mismatched.push(entry.file);
    }
    expect(mismatched).toEqual([]);
  });
});
