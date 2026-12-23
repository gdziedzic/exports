/**
 * DevChef - Shortcut Registry
 *
 * The single place where global keyboard shortcuts are declared, matched and
 * documented. Every feature registers its combo here instead of attaching its
 * own `keydown` listener, which gives us:
 *
 *  - conflict detection (two features can never silently share a combo),
 *  - a guard against combos the browser reserves (Ctrl+W, Ctrl+Shift+T, ...),
 *  - layout-safe matching (`?`, `Shift+1`, `Ctrl+Shift+.` work on real keyboards),
 *  - a keyboard help dialog generated from what is actually bound.
 *
 * Combo syntax: modifiers joined with `+`, case-insensitive. `Ctrl`, `Cmd`,
 * `Meta` and `Mod` all mean "Ctrl on Windows/Linux, Cmd on macOS".
 *   'Ctrl+K'  'Ctrl+Shift+F'  'Mod+Shift+Space'  '/'  '?'  'F1'
 */

/** Combos browsers do not let a page override (or that quit the browser). */
export const BROWSER_RESERVED = Object.freeze([
  'Mod+N', 'Mod+T', 'Mod+W', 'Mod+Shift+N', 'Mod+Shift+T', 'Mod+Shift+W', 'Mod+Shift+Q',
]);

/** Printable symbols whose `event.key` already encodes the Shift state. */
const SHIFTED_SYMBOLS = new Set('?!@#$%^&*()_+{}|:"<>~'.split(''));

/** Unshifted symbols/digits are matched on the physical key, not the glyph. */
const CODE_BY_KEY = {
  '.': 'Period', ',': 'Comma', '/': 'Slash', '`': 'Backquote', '\\': 'Backslash',
  ';': 'Semicolon', "'": 'Quote', '[': 'BracketLeft', ']': 'BracketRight',
  '-': 'Minus', '=': 'Equal',
};

const NAMED_KEYS = {
  space: 'Space', enter: 'Enter', return: 'Enter', esc: 'Escape', escape: 'Escape',
  tab: 'Tab', delete: 'Delete', del: 'Delete', backspace: 'Backspace',
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
};

const MODIFIER_ALIASES = {
  ctrl: 'Mod', control: 'Mod', cmd: 'Mod', command: 'Mod', meta: 'Mod', mod: 'Mod',
  alt: 'Alt', option: 'Alt', opt: 'Alt', shift: 'Shift',
};

/**
 * Parse a combo into its canonical parts.
 * @param {string} combo
 * @returns {{mod: boolean, alt: boolean, shift: boolean, key: string, canonical: string}}
 */
export function parseCombo(combo) {
  if (typeof combo !== 'string' || !combo.trim()) {
    throw new Error(`Invalid shortcut combo: ${JSON.stringify(combo)}`);
  }
  // "Ctrl++" style: a trailing '+' is the key itself.
  const raw = combo.trim();
  const keyIsPlus = raw === '+' || raw.endsWith('++');
  const parts = (keyIsPlus ? raw.slice(0, -1) : raw).split('+').map(p => p.trim()).filter(Boolean);
  let key = keyIsPlus ? '+' : parts.pop();
  if (!key) throw new Error(`Invalid shortcut combo: ${combo}`);

  const out = { mod: false, alt: false, shift: false };
  for (const part of parts) {
    const alias = MODIFIER_ALIASES[part.toLowerCase()];
    if (!alias) throw new Error(`Unknown modifier "${part}" in shortcut "${combo}"`);
    out[alias.toLowerCase()] = true;
  }

  const lower = key.toLowerCase();
  if (NAMED_KEYS[lower]) key = NAMED_KEYS[lower];
  else if (/^f([1-9]|1[0-2])$/i.test(key)) key = key.toUpperCase();
  else if (key.length === 1) key = key.toUpperCase();
  else throw new Error(`Unknown key "${key}" in shortcut "${combo}"`);

  // Shifted symbols carry Shift implicitly: "Shift+?" is just "?".
  if (SHIFTED_SYMBOLS.has(key)) out.shift = false;

  const canonical = [out.mod && 'Mod', out.alt && 'Alt', out.shift && 'Shift', key]
    .filter(Boolean).join('+');
  return { ...out, key, canonical };
}

/** Canonical form of a combo ('ctrl+shift+f' -> 'Mod+Shift+F'). */
export function normalizeCombo(combo) {
  return parseCombo(combo).canonical;
}

/** Human readable form for the UI ('Mod+Shift+F' -> 'Ctrl+Shift+F'). */
export function formatCombo(combo, { mac = false } = {}) {
  const { mod, alt, shift, key } = parseCombo(combo);
  const keyLabel = key === 'Escape' ? 'Esc' : key;
  return [mod && (mac ? 'Cmd' : 'Ctrl'), alt && (mac ? 'Option' : 'Alt'), shift && 'Shift', keyLabel]
    .filter(Boolean).join('+');
}

function keyMatches(event, key) {
  const eventKey = typeof event.key === 'string' ? event.key : '';

  if (/^[A-Z]$/.test(key)) {
    if (eventKey.length === 1 && eventKey.toLowerCase() === key.toLowerCase()) return true;
    // Non-latin layouts report a different glyph; the physical key still matches.
    return event.code === `Key${key}`;
  }
  if (/^[0-9]$/.test(key)) {
    // Shift+1 reports '!' on US layouts, so match the physical key.
    return event.code === `Digit${key}` || event.code === `Numpad${key}` || eventKey === key;
  }
  if (SHIFTED_SYMBOLS.has(key)) return eventKey === key;
  if (CODE_BY_KEY[key]) return event.code === CODE_BY_KEY[key] || eventKey === key;
  if (key === 'Space') return eventKey === ' ' || eventKey === 'Spacebar' || event.code === 'Space';
  return eventKey === key;
}

/**
 * Does a keyboard event match a combo?
 * Modifiers must match exactly, except Shift for shifted symbols such as `?`.
 */
export function matchesEvent(event, combo) {
  const parsed = typeof combo === 'string' ? parseCombo(combo) : combo;
  const mod = !!(event.ctrlKey || event.metaKey);
  if (mod !== parsed.mod) return false;
  if (!!event.altKey !== parsed.alt) return false;
  if (!SHIFTED_SYMBOLS.has(parsed.key) && !!event.shiftKey !== parsed.shift) return false;
  return keyMatches(event, parsed.key);
}

function isEditable(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!target.isContentEditable;
}

/** Scopes clash when either is global, or both name the same tool. */
function scopesOverlap(a, b) {
  return a === 'global' || b === 'global' || a === b;
}

export class ShortcutRegistry {
  constructor() {
    /** @type {Map<string, object>} */
    this.entries = new Map();
    /** Registrations that were refused, with the reason. */
    this.rejected = [];
    this.fallback = null;
    this._target = null;
    this._listener = (event) => this.handleKeyDown(event);
  }

  /**
   * Register a shortcut.
   * @param {Object} def
   * @param {string} def.id Unique id, e.g. 'app.deep-search'
   * @param {string|string[]} def.combo One combo, or alternatives bound to the same action
   * @param {string} def.description Shown in the help dialog
   * @param {Function} [def.handler] Called with the KeyboardEvent
   * @param {string} [def.group='General'] Help dialog section
   * @param {boolean} [def.allowInInput=false] Fire while typing in a field
   * @param {string} [def.scope='global'] 'global' or 'tool:<tool-id>'
   * @param {boolean} [def.repeatable=false] Fire on auto-repeat while held
   * @param {boolean} [def.helpOnly=false] Document only; nothing is bound
   * @param {string} [def.label] Free-form key label for a helpOnly row
   * @returns {boolean} false when the registration was refused (see `rejected`)
   */
  register(def) {
    // Help-only rows may carry a free-form label ('\u2191 / \u2193') instead of a combo.
    const combos = def.helpOnly && def.label ? [] : [].concat(def.combo).map(normalizeCombo);
    const entry = {
      id: def.id,
      combos,
      label: def.label || '',
      description: def.description || '',
      group: def.group || 'General',
      handler: def.handler || null,
      allowInInput: !!def.allowInInput,
      scope: def.scope || 'global',
      repeatable: !!def.repeatable,
      helpOnly: !!def.helpOnly,
    };
    if (!entry.id) throw new Error('Shortcut needs an id');
    if (!entry.helpOnly && typeof entry.handler !== 'function') {
      throw new Error(`Shortcut "${entry.id}" needs a handler`);
    }

    if (!entry.helpOnly) {
      for (const combo of combos) {
        if (BROWSER_RESERVED.includes(combo)) {
          return this._reject(entry, combo, 'browser-reserved');
        }
        const clash = this.#findClash(entry, combo);
        if (clash) return this._reject(entry, combo, 'conflict', clash.id);
      }
    }

    // Re-registering the same id replaces it (module re-init, tool re-open).
    this.entries.set(entry.id, entry);
    if (!entry.helpOnly) this.attach();
    return true;
  }

  #findClash(entry, combo) {
    for (const other of this.entries.values()) {
      if (other.id === entry.id || other.helpOnly) continue;
      if (other.combos.includes(combo) && scopesOverlap(entry.scope, other.scope)) return other;
    }
    return null;
  }

  _reject(entry, combo, reason, conflictsWith) {
    const record = { id: entry.id, combo, reason, conflictsWith };
    this.rejected.push(record);
    console.error(
      `[shortcuts] "${entry.id}" not bound to ${combo}: ` +
      (reason === 'conflict' ? `already used by "${conflictsWith}"` : 'reserved by the browser')
    );
    return false;
  }

  unregister(id) {
    return this.entries.delete(id);
  }

  /** @returns {Array} all registrations (including help-only ones) */
  getAll() {
    return [...this.entries.values()];
  }

  /**
   * Every combo claimed by more than one live registration. Always empty
   * unless entries were added behind `register()`'s back; kept for tests.
   */
  findConflicts() {
    const seen = new Map();
    const conflicts = [];
    for (const entry of this.entries.values()) {
      if (entry.helpOnly) continue;
      for (const combo of entry.combos) {
        for (const prior of seen.get(combo) || []) {
          if (scopesOverlap(prior.scope, entry.scope)) {
            conflicts.push({ combo, ids: [prior.id, entry.id] });
          }
        }
        seen.set(combo, [...(seen.get(combo) || []), entry]);
      }
    }
    return conflicts;
  }

  /** Entries grouped for the help dialog: [{ group, items: [{keys, description}] }] */
  getHelpGroups({ mac = false } = {}) {
    const groups = new Map();
    for (const entry of this.entries.values()) {
      if (!entry.description) continue;
      if (!groups.has(entry.group)) groups.set(entry.group, []);
      groups.get(entry.group).push({
        id: entry.id,
        keys: entry.label ? [entry.label] : entry.combos.map(c => formatCombo(c, { mac })),
        description: entry.description,
      });
    }
    return [...groups.entries()].map(([group, items]) => ({ group, items }));
  }

  /**
   * Called with the event when no registered combo matched. Lets user-defined
   * shortcuts (Universal Favorites) share the one listener.
   */
  setFallback(fn) {
    this.fallback = typeof fn === 'function' ? fn : null;
  }

  attach(target = (typeof document !== 'undefined' ? document : null)) {
    if (!target || this._target === target) return;
    this.detach();
    target.addEventListener('keydown', this._listener);
    this._target = target;
  }

  detach() {
    if (this._target) this._target.removeEventListener('keydown', this._listener);
    this._target = null;
  }

  handleKeyDown(event) {
    if (event.isComposing || event.defaultPrevented) return;
    const editing = isEditable(event.target);

    for (const entry of this.entries.values()) {
      if (entry.helpOnly) continue;
      if (!entry.combos.some(combo => matchesEvent(event, combo))) continue;
      if (editing && !entry.allowInInput) continue;
      if (event.repeat && !entry.repeatable) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      try {
        entry.handler(event);
      } catch (error) {
        console.error(`[shortcuts] "${entry.id}" failed:`, error);
      }
      return;
    }

    if (this.fallback) {
      try {
        this.fallback(event);
      } catch (error) {
        console.error('[shortcuts] fallback failed:', error);
      }
    }
  }
}

export const shortcuts = new ShortcutRegistry();
