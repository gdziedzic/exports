/**
 * DevChef - Tool UX layer
 *
 * Behaviour every tool gets for free, so each one is "open, paste, done":
 *
 *  1. The main input is focused on open (paste immediately, no click).
 *  2. Ctrl+Enter (Cmd+Enter) runs the tool's primary action, from any field.
 *  3. Opt-in live mode: results update as you type/paste, no button needed.
 *
 * Tools opt in/out and fine-tune through an optional `ux` block in their manifest:
 *
 *   "ux": { "primary": "#input", "run": "#decode-btn", "live": true, "liveDelay": 400 }
 *
 *   primary   selector of the main input (default: first editable textarea/text input)
 *   run       selector of the primary action (default: first primary-styled action button)
 *   live      re-run the action whenever the main input changes (default: false)
 *   liveDelay debounce in ms (default 400)
 *   autofocus set false to leave focus alone (default: true)
 *
 * Tools that handle Ctrl+Enter themselves are untouched: the shortcut registry
 * ignores events a tool already handled (preventDefault).
 */

import { shortcuts } from './shortcuts.js';

/** Buttons that are never "the" primary action, whatever their styling. */
const NOT_PRIMARY = /\b(copy|clear|reset|cancel|close|delete|remove|add|new|import|export|download|upload|load|sample|example|save|paste|swap|toggle|help|back)\b/i;

const FIELD_SELECTOR = [
  'textarea:not([readonly]):not([disabled])',
  'input:not([type]):not([readonly]):not([disabled])',
  'input[type="text"]:not([readonly]):not([disabled])',
  'input[type="search"]:not([readonly]):not([disabled])',
  'input[type="url"]:not([readonly]):not([disabled])',
  'input[type="number"]:not([readonly]):not([disabled])',
].join(',');

let activeUx = null;
let startupOpen = false;

/**
 * Wrap the app's automatic first open (URL / last used tool). Autofocus then
 * yields to anything the user already focused, e.g. the sidebar search.
 */
export function duringStartup(fn) {
  startupOpen = true;
  try {
    return fn();
  } finally {
    startupOpen = false;
  }
}

function isVisible(el) {
  return !!el && el.isConnected && !el.closest('[hidden]') && el.getClientRects().length > 0;
}

function labelOf(el) {
  return (el.getAttribute?.('label') || el.textContent || el.getAttribute?.('aria-label') || '').trim();
}

/** Resolve an optional selector, tolerating tools that re-render their markup. */
function resolve(container, selector) {
  if (!selector) return null;
  try {
    return container.querySelector(selector);
  } catch {
    return null;
  }
}

export function findPrimaryInput(container, ux = {}) {
  const explicit = resolve(container, ux.primary);
  if (explicit) return explicit;
  return Array.from(container.querySelectorAll(FIELD_SELECTOR)).find(isVisible) || null;
}

export function findRunButton(container, ux = {}) {
  const explicit = resolve(container, ux.run);
  if (explicit) return explicit;

  const candidates = Array.from(container.querySelectorAll('tool-button, button:not(tool-button button)'))
    .filter(btn => !btn.disabled && !btn.hasAttribute('disabled') && isVisible(btn));

  const isPrimary = btn => {
    const variant = btn.getAttribute('variant');
    return variant === 'primary' || /\b(primary|btn-primary|run|action)\b/.test(btn.className || '');
  };

  return candidates.find(btn => isPrimary(btn) && !NOT_PRIMARY.test(labelOf(btn))) || null;
}

function readValue(el) {
  if (!el) return '';
  if (typeof el.getValue === 'function') return el.getValue() ?? '';
  return el.value ?? '';
}

/**
 * Focus the main input without triggering "deep focus" (which dims the sidebar):
 * that mode should only engage once the user actually interacts. The flag is
 * dropped on the first real key/pointer event and focus state is re-evaluated.
 */
function focusField(el) {
  if (!el) return;
  const target = typeof el.focus === 'function' ? el : el.querySelector?.('textarea, input');
  if (!target) return;

  const body = document.body;
  body.dataset.uxAutofocus = '1';
  target.focus({ preventScroll: true });

  const release = () => {
    document.removeEventListener('keydown', release, true);
    document.removeEventListener('pointerdown', release, true);
    if (!body.dataset.uxAutofocus) return;
    delete body.dataset.uxAutofocus;
    // Re-evaluate after the event settles, so a click elsewhere wins over the old focus.
    setTimeout(() => {
      const active = document.activeElement;
      if (active && active !== body) active.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    }, 0);
  };
  document.addEventListener('keydown', release, true);
  document.addEventListener('pointerdown', release, true);
}

/**
 * Wire the UX layer onto a freshly initialised tool.
 * @param {HTMLElement} container - the workspace holding the tool
 * @param {Object} [manifest] - tool manifest (may carry a `ux` block)
 */
/**
 * Progressive disclosure. Wraps each matching block in a native <details> so
 * rarely-needed controls stay one click away without crowding the tool.
 * Moves the nodes (ids and listeners survive). Open/closed state is remembered per tool.
 *
 * rule: { selector, label, open?, group? }  - `group` wraps all matches into one disclosure.
 */
export function applyCollapse(container, rules, toolId = 'tool') {
  if (!container || !Array.isArray(rules)) return [];
  const made = [];
  rules.forEach((rule, index) => {
    const nodes = [...container.querySelectorAll(rule.selector)]
      .filter(node => !node.closest('details.tool-advanced') && !node.closest('dialog, .modal'));
    if (!nodes.length) return;
    const batches = rule.group ? [nodes] : nodes.map(node => [node]);
    batches.forEach((batch, n) => {
      const details = document.createElement('details');
      details.className = 'tool-advanced';
      const summary = document.createElement('summary');
      summary.textContent = rule.label;
      details.append(summary);
      const key = `devchef-adv:${toolId}:${index}:${n}`;
      let stored = null;
      try { stored = localStorage.getItem(key); } catch { /* storage unavailable */ }
      details.open = stored === null ? Boolean(rule.open) : stored === '1';
      details.addEventListener('toggle', () => {
        try { localStorage.setItem(key, details.open ? '1' : '0'); } catch { /* ignore */ }
      });
      batch[0].before(details);
      const body = document.createElement('div');
      body.className = 'tool-advanced-body';
      body.append(...batch);
      details.append(body);
      made.push(details);
    });
  });
  return made;
}

export function applyToolUx(container, manifest = {}) {
  activeUx?.dispose();
  activeUx = null;
  if (!container) return null;

  const ux = manifest.ux || {};
  applyCollapse(container, ux.collapse, manifest.id);
  const state = { container, ux, timer: null, dispose() { clearTimeout(this.timer); } };
  activeUx = state;

  const primary = findPrimaryInput(container, ux);

  const userIsElsewhere = startupOpen && document.activeElement && document.activeElement !== document.body;
  if (ux.autofocus !== false && primary && !userIsElsewhere && window.matchMedia?.('(pointer: fine)').matches) {
    focusField(primary);
  }

  if (ux.live && primary) {
    const delay = Number.isFinite(ux.liveDelay) ? ux.liveDelay : 400;
    const run = () => {
      if (activeUx !== state || !readValue(primary).trim()) return;
      findRunButton(container, ux)?.click();
    };
    // Both the native and the component event fire; debouncing collapses them.
    container.addEventListener('input', event => {
      if (event.target !== primary && !primary.contains?.(event.target)) return;
      clearTimeout(state.timer);
      state.timer = setTimeout(run, delay);
    });
    // Resume: a restored/pre-filled input shows its result immediately.
    if (readValue(primary).trim()) queueMicrotask(run);
  }

  return state;
}

/** Run the current tool's primary action. Returns true if something ran. */
export function runPrimaryAction() {
  if (!activeUx) return false;
  const btn = findRunButton(activeUx.container, activeUx.ux);
  if (!btn) return false;
  btn.click();
  return true;
}

let registered = false;
export function registerToolUxShortcuts() {
  if (registered) return;
  registered = true;
  shortcuts.register({
    id: 'tool.run',
    combo: 'Ctrl+Enter',
    description: 'Run the tool (primary action)',
    group: 'Tools',
    allowInInput: true,
    handler: () => { runPrimaryAction(); },
  });
}
