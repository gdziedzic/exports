import { describe, it, expect } from 'vitest';
import { computeSync, SYNCED_FIELDS } from '../../scripts/sync-tool-index.mjs';

describe('tools/index.json', () => {
  it('carries the manifest fields the app needs before a tool is opened', () => {
    const { changed } = computeSync();
    expect(changed, `Stale index entries: ${changed.join(', ')}. Run "npm run sync:index".`).toEqual([]);
  });

  it('gives every tool a description so startup never has to fetch tool files', () => {
    const { entries } = computeSync();
    const missing = entries.filter((e) => !e.description).map((e) => e.id);
    expect(missing).toEqual([]);
    expect(SYNCED_FIELDS).toContain('ux');
  });
});
