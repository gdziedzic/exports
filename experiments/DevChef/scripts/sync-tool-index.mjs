#!/usr/bin/env node
/**
 * Keeps tools/index.json in step with each tool's own <script type="devchef-manifest">.
 *
 * Startup reads metadata from index.json alone (no per-tool requests); the tool files are
 * fetched lazily. So the fields the UI needs before a tool opens must live in the index:
 * description, version, keywords and ux are copied from each tool's manifest.
 *
 *   node scripts/sync-tool-index.mjs          write changes
 *   node scripts/sync-tool-index.mjs --check  exit 1 when the index is stale
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SYNCED_FIELDS = ['description', 'version', 'keywords', 'ux'];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const indexPath = path.join(root, 'tools', 'index.json');

function readManifest(file) {
  const html = fs.readFileSync(path.join(root, 'tools', file), 'utf8');
  const match = html.match(/<script type="devchef-manifest">([\s\S]*?)<\/script>/);
  if (!match) throw new Error(`${file}: no devchef-manifest block`);
  return JSON.parse(match[1]);
}

/** @returns {{entries: object[], changed: string[]}} the synced entries and ids that differ */
export function computeSync() {
  const raw = fs.readFileSync(indexPath, 'utf8');
  const entries = JSON.parse(raw);
  const changed = [];
  const synced = entries.map((entry) => {
    const manifest = readManifest(entry.file);
    const next = { ...entry };
    for (const field of SYNCED_FIELDS) {
      if (manifest[field] === undefined) delete next[field];
      else next[field] = manifest[field];
    }
    if (JSON.stringify(next) !== JSON.stringify(entry)) changed.push(entry.id);
    return next;
  });
  return { raw, entries: synced, changed };
}

export function writeSync() {
  const { raw, entries, changed } = computeSync();
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  fs.writeFileSync(indexPath, JSON.stringify(entries, null, 2).replace(/\n/g, eol) + eol);
  return changed;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const { changed } = computeSync();
    if (changed.length) {
      console.error(`tools/index.json is out of date for: ${changed.join(', ')}\nRun: npm run sync:index`);
      process.exit(1);
    }
    console.log('tools/index.json is in sync with the tool manifests.');
  } else {
    const changed = writeSync();
    console.log(changed.length ? `Updated ${changed.length} entries: ${changed.join(', ')}` : 'Already in sync.');
  }
}
