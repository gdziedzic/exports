import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const TOOLS_DIR = path.resolve('tools');
const files = readdirSync(TOOLS_DIR).filter(f => /\.(html|js)$/.test(f) && !f.startsWith('_'));
const read = f => readFileSync(path.join(TOOLS_DIR, f), 'utf8');

// Strip comments/CSS so selectors and prose never trip the checks.
const code = f => read(f).replace(/<!--[\s\S]*?-->/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

describe('tools use the shared control suite', () => {
  it('never call native alert/confirm/prompt (use core/notifications.js)', () => {
    const offenders = files.filter(f => /(?<![.\w])(alert|confirm|prompt)\(/.test(code(f)));
    expect(offenders).toEqual([]);
  });

  it('never ship raw radio inputs (use <tool-radio-group>)', () => {
    const offenders = files.filter(f => /type=["']radio["']/.test(code(f)));
    expect(offenders).toEqual([]);
  });

  it('never ship hand-rolled tab/pill buttons (use <tool-tabs> / <tool-chips>)', () => {
    const pattern = /class=["'][^"']*\b(tab-btn|mode-btn|theme-tab|category-tab|pf-pill|apb-pill)\b/;
    const offenders = files.filter(f => pattern.test(code(f)));
    expect(offenders).toEqual([]);
  });

  it('never re-implement shared helpers (download blobs, escapeHtml, FileReader)', () => {
    const offenders = files.filter(f => {
      const src = code(f);
      return /function escapeHtml\s*\(/.test(src) || /new FileReader\(/.test(src) || /URL\.createObjectURL\(/.test(src);
    });
    expect(offenders).toEqual([]);
  });
});
