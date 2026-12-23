import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  ShortcutRegistry, parseCombo, normalizeCombo, formatCombo, matchesEvent, BROWSER_RESERVED,
} from '../../core/shortcuts.js';

const root = resolve(import.meta.dirname, '../..');

/** A keyboard event shaped like what real browsers send. */
const ev = (init) => ({
  key: '', code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
  repeat: false, isComposing: false, defaultPrevented: false,
  target: { tagName: 'DIV' }, preventDefault() { this.defaultPrevented = true; }, ...init,
});

describe('combo parsing', () => {
  it('normalises aliases and case', () => {
    expect(normalizeCombo('ctrl+shift+f')).toBe('Mod+Shift+F');
    expect(normalizeCombo('Cmd+Shift+F')).toBe('Mod+Shift+F');
    expect(normalizeCombo('Shift+Ctrl+f')).toBe('Mod+Shift+F');
    expect(normalizeCombo('esc')).toBe('Escape');
    expect(normalizeCombo('Shift+?')).toBe('?');
  });

  it('rejects unknown modifiers and keys', () => {
    expect(() => parseCombo('Hyper+K')).toThrow();
    expect(() => parseCombo('Ctrl+Banana')).toThrow();
    expect(() => parseCombo('')).toThrow();
  });

  it('formats for display', () => {
    expect(formatCombo('Mod+Shift+F')).toBe('Ctrl+Shift+F');
    expect(formatCombo('Mod+Shift+F', { mac: true })).toBe('Cmd+Shift+F');
    expect(formatCombo('Escape')).toBe('Esc');
  });
});

describe('matching real keyboard events', () => {
  it('matches letters regardless of Caps Lock / Shift casing', () => {
    expect(matchesEvent(ev({ key: 'F', code: 'KeyF', ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+F')).toBe(true);
    expect(matchesEvent(ev({ key: 'f', code: 'KeyF', ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+F')).toBe(true);
  });

  it('matches "?" even though a real keyboard holds Shift for it', () => {
    expect(matchesEvent(ev({ key: '?', code: 'Slash', shiftKey: true }), '?')).toBe(true);
  });

  it('matches Ctrl+Shift+digit although the browser reports "!" for Shift+1', () => {
    expect(matchesEvent(ev({ key: '!', code: 'Digit1', ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+1')).toBe(true);
  });

  it('matches Ctrl+Shift+. although the browser reports ">"', () => {
    expect(matchesEvent(ev({ key: '>', code: 'Period', ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+.')).toBe(true);
  });

  it('does not confuse "/" with "?"', () => {
    expect(matchesEvent(ev({ key: '?', code: 'Slash', shiftKey: true }), '/')).toBe(false);
    expect(matchesEvent(ev({ key: '/', code: 'Slash' }), '/')).toBe(true);
  });

  it('requires modifiers to match exactly', () => {
    const ctrlK = ev({ key: 'k', code: 'KeyK', ctrlKey: true });
    expect(matchesEvent(ctrlK, 'Ctrl+K')).toBe(true);
    expect(matchesEvent(ctrlK, 'Ctrl+Shift+K')).toBe(false);
    expect(matchesEvent(ev({ key: 'k', code: 'KeyK' }), 'Ctrl+K')).toBe(false);
    expect(matchesEvent(ev({ key: 'k', code: 'KeyK', ctrlKey: true, altKey: true }), 'Ctrl+K')).toBe(false);
  });

  it('treats Cmd and Ctrl alike and matches named keys', () => {
    expect(matchesEvent(ev({ key: 'k', code: 'KeyK', metaKey: true }), 'Ctrl+K')).toBe(true);
    expect(matchesEvent(ev({ key: ' ', code: 'Space', ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+Space')).toBe(true);
    expect(matchesEvent(ev({ key: 'F12', code: 'F12' }), 'F12')).toBe(true);
  });
});

describe('ShortcutRegistry', () => {
  let registry;
  beforeEach(() => {
    registry = new ShortcutRegistry();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('rejects a second feature claiming the same combo', () => {
    expect(registry.register({ id: 'a', combo: 'Ctrl+Shift+L', handler: () => {} })).toBe(true);
    expect(registry.register({ id: 'b', combo: 'ctrl+shift+l', handler: () => {} })).toBe(false);
    expect(registry.rejected).toEqual([
      { id: 'b', combo: 'Mod+Shift+L', reason: 'conflict', conflictsWith: 'a' },
    ]);
    expect(registry.findConflicts()).toEqual([]);
  });

  it('detects a conflict through any alias combo', () => {
    registry.register({ id: 'a', combo: ['F12', 'Ctrl+Shift+I'], handler: () => {} });
    expect(registry.register({ id: 'b', combo: 'Ctrl+Shift+I', handler: () => {} })).toBe(false);
  });

  it('refuses combos the browser reserves', () => {
    for (const combo of BROWSER_RESERVED) {
      expect(registry.register({ id: `r-${combo}`, combo, handler: () => {} })).toBe(false);
    }
    expect(registry.rejected.every(r => r.reason === 'browser-reserved')).toBe(true);
  });

  it('lets two different tools reuse a combo but not shadow a global one', () => {
    expect(registry.register({ id: 'g', combo: 'Ctrl+S', handler: () => {} })).toBe(true);
    expect(registry.register({ id: 't1', combo: 'Ctrl+S', scope: 'tool:a', handler: () => {} })).toBe(false);
    expect(registry.register({ id: 't2', combo: 'Ctrl+Enter', scope: 'tool:a', handler: () => {} })).toBe(true);
    expect(registry.register({ id: 't3', combo: 'Ctrl+Enter', scope: 'tool:b', handler: () => {} })).toBe(true);
  });

  it('re-registering the same id replaces it instead of conflicting', () => {
    const first = vi.fn();
    const second = vi.fn();
    registry.register({ id: 'a', combo: 'Ctrl+J', handler: first });
    expect(registry.register({ id: 'a', combo: 'Ctrl+J', handler: second })).toBe(true);
    registry.handleKeyDown(ev({ key: 'j', code: 'KeyJ', ctrlKey: true }));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('dispatches once, prevents default, and skips typing fields unless allowed', () => {
    const open = vi.fn();
    const inputOk = vi.fn();
    registry.register({ id: 'open', combo: 'Ctrl+O', handler: open });
    registry.register({ id: 'ok', combo: 'Ctrl+Shift+O', handler: inputOk, allowInInput: true });

    const inTextarea = { tagName: 'TEXTAREA' };
    registry.handleKeyDown(ev({ key: 'o', code: 'KeyO', ctrlKey: true, target: inTextarea }));
    expect(open).not.toHaveBeenCalled();

    const typed = ev({ key: 'O', code: 'KeyO', ctrlKey: true, shiftKey: true, target: inTextarea });
    registry.handleKeyDown(typed);
    expect(inputOk).toHaveBeenCalledTimes(1);
    expect(typed.defaultPrevented).toBe(true);

    registry.handleKeyDown(ev({ key: 'o', code: 'KeyO', ctrlKey: true }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('treats contenteditable and select as typing fields', () => {
    const fn = vi.fn();
    registry.register({ id: 'slash', combo: '/', handler: fn });
    registry.handleKeyDown(ev({ key: '/', code: 'Slash', target: { tagName: 'DIV', isContentEditable: true } }));
    registry.handleKeyDown(ev({ key: '/', code: 'Slash', target: { tagName: 'SELECT' } }));
    expect(fn).not.toHaveBeenCalled();
  });

  it('ignores key auto-repeat and IME composition', () => {
    const fn = vi.fn();
    registry.register({ id: 'k', combo: 'Ctrl+K', handler: fn });
    registry.handleKeyDown(ev({ key: 'k', code: 'KeyK', ctrlKey: true, repeat: true }));
    registry.handleKeyDown(ev({ key: 'k', code: 'KeyK', ctrlKey: true, isComposing: true }));
    expect(fn).not.toHaveBeenCalled();
  });

  it('a throwing handler does not break dispatch', () => {
    registry.register({ id: 'boom', combo: 'Ctrl+J', handler: () => { throw new Error('x'); } });
    expect(() => registry.handleKeyDown(ev({ key: 'j', code: 'KeyJ', ctrlKey: true }))).not.toThrow();
  });

  it('calls the fallback only when nothing matched', () => {
    const fallback = vi.fn();
    registry.register({ id: 'k', combo: 'Ctrl+K', handler: () => {} });
    registry.setFallback(fallback);
    registry.handleKeyDown(ev({ key: 'k', code: 'KeyK', ctrlKey: true }));
    expect(fallback).not.toHaveBeenCalled();
    registry.handleKeyDown(ev({ key: 'x', code: 'KeyX' }));
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('builds help groups from live registrations, including help-only rows', () => {
    registry.register({ id: 'k', combo: ['Ctrl+K'], description: 'Palette', group: 'Navigation', handler: () => {} });
    registry.register({ id: 'nav', label: '\u2191 / \u2193', description: 'Move', group: 'Navigation', helpOnly: true });
    registry.register({ id: 'silent', combo: 'Ctrl+J', handler: () => {} });
    const groups = registry.getHelpGroups();
    expect(groups).toEqual([{
      group: 'Navigation',
      items: [
        { id: 'k', keys: ['Ctrl+K'], description: 'Palette' },
        { id: 'nav', keys: ['\u2191 / \u2193'], description: 'Move' },
      ],
    }]);
  });
});

describe('source guard: no ad-hoc global shortcuts', () => {
  const walk = (dir) => readdirSync(dir).flatMap(name => {
    const full = join(dir, name);
    if (name === 'node_modules' || name === 'tests') return [];
    return statSync(full).isDirectory() ? walk(full) : [full];
  });

  // core/hotkeys.js is an unused legacy manager; shortcuts.js is the registry itself.
  const allowed = new Set(['core/shortcuts.js', 'core/hotkeys.js']);
  const files = [...walk(join(root, 'core')), join(root, 'app.js')]
    .filter(f => f.endsWith('.js'))
    .map(f => f.slice(root.length + 1).replaceAll('\\', '/'))
    .filter(f => !allowed.has(f));

  it('has no modifier-key combos matched by hand outside the registry', () => {
    const offenders = [];
    for (const file of files) {
      const lines = readFileSync(join(root, file), 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/(ctrlKey|metaKey)\s*\)?\s*&&.*\be\.(key|code)\b/.test(line)) {
          offenders.push(`${file}:${i + 1}: ${line.trim()}`);
        }
      });
    }
    expect(offenders, 'register these through core/shortcuts.js instead').toEqual([]);
  });
});
