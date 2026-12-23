#!/usr/bin/env node
/**
 * Syntax-checks every script DevChef ships: core modules, app.js, sw.js and the
 * inline <script> blocks of every tool (the tools are single-file HTML, so a
 * typo in one only shows up when somebody opens it). No dependencies.
 *
 *   node scripts/check-syntax.mjs
 */
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'devchef-syntax-'));
const failures = [];
let checked = 0;

function check(file, label) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  checked += 1;
  if (result.status !== 0) {
    failures.push(`${label}\n${(result.stderr || '').split('\n').slice(0, 6).join('\n')}`);
  }
}

// Plain JS files. `.mjs` copies make Node parse them as ES modules regardless of nearest package.json.
const jsFiles = ['app.js', 'sw.js',
  ...readdirSync(join(root, 'core')).filter(name => name.endsWith('.js')).map(name => `core/${name}`),
  ...readdirSync(join(root, 'tools')).filter(name => name.endsWith('.js')).map(name => `tools/${name}`)];
for (const rel of jsFiles) check(join(root, rel), rel);

// Inline scripts of every tool page.
const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
for (const name of readdirSync(join(root, 'tools')).filter(n => n.endsWith('.html'))) {
  const html = readFileSync(join(root, 'tools', name), 'utf8');
  let index = 0;
  for (const [, attrs, body] of html.matchAll(SCRIPT)) {
    index += 1;
    if (/\bsrc\s*=/.test(attrs) || !body.trim()) continue;
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1] ?? 'text/javascript';
    if (type === 'devchef-manifest' || type === 'application/json') {
      try { JSON.parse(body); checked += 1; } catch (error) {
        failures.push(`tools/${name} <script #${index} ${type}>\n${error.message}`);
      }
      continue;
    }
    if (!['module', 'text/javascript', 'application/javascript'].includes(type)) continue;
    const file = join(tmp, `${name}.${index}.mjs`);
    writeFileSync(file, body);
    check(file, `tools/${name} <script #${index}>`);
  }
}

rmSync(tmp, { recursive: true, force: true });

if (failures.length) {
  console.error(`\n${failures.length} syntax problem(s):\n`);
  for (const failure of failures) console.error(`- ${failure}\n`);
  process.exit(1);
}
console.log(`Syntax OK: ${checked} scripts checked.`);
