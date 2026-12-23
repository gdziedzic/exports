/**
 * Sidebar UX: explainer hints for every pinned control, a resizable
 * sidebar, and show/hide. One module so app.js stays thin.
 *
 * - Hints use event delegation, so buttons that other modules add later
 *   (flow canvas, settings, ...) are covered without extra wiring.
 * - Width and visibility persist in localStorage.
 */

import { escapeHtml } from './tool-utils.js';

const WIDTH_KEY = 'devchef-sidebar-width';
const HIDDEN_KEY = 'devchef-sidebar-hidden';
export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 520;
export const SIDEBAR_DEFAULT = 300;

/**
 * What / why / how for each pinned control. `selector` is matched with closest().
 * Keep shortcut text in sync with the registry in app.js.
 */
export const PINNED_HINTS = [
  { selector: '#home-button', title: 'Home',
    what: 'Returns to the DevChef start screen.',
    why: 'A quick way out of any tool.', how: 'Click the DevChef title.' },
  { selector: '#clarity-toggle-btn', title: 'Adaptive clarity', shortcut: 'Ctrl+Shift+.',
    what: 'Dims the sidebar while you type in a tool.',
    why: 'Keeps attention on your data; the sidebar returns when you hover it.', how: 'Click to turn on or off.' },
  { selector: '#save-snapshot-btn', title: 'Save snapshot', shortcut: 'Ctrl+Shift+S',
    what: 'Saves the current tool, its inputs and settings as a snapshot.',
    why: 'Lets you come back to a half-finished job or reuse a setup.', how: 'Click, name it, confirm.' },
  { selector: '#manage-snapshots-btn', title: 'Snapshots', shortcut: 'Ctrl+Shift+G',
    what: 'Lists saved snapshots.',
    why: 'Restore, rename or delete earlier work.', how: 'Click, then pick a snapshot to restore.' },
  { selector: '#theme-toggle', title: 'Theme',
    what: 'Switches between light and dark.', why: 'Comfort in different lighting.', how: 'Click to toggle.' },
  { selector: '#quick-actions-btn', title: 'Quick actions', shortcut: 'Ctrl+Space',
    what: 'A menu of common actions such as pasting from the clipboard into a tool.',
    why: 'Fastest route when you already know what you want to do.', how: 'Click, then choose an action.' },
  { selector: '#flow-canvas-btn', title: 'Flow canvas', shortcut: 'Ctrl+Shift+L',
    what: 'A visual canvas where you chain tools into a pipeline.',
    why: 'Runs several tools in sequence on the same data.', how: 'Click, drag tools onto the canvas, connect them.' },
  { selector: '#settings-btn', title: 'Settings', shortcut: 'Ctrl+,',
    what: 'App preferences.', why: 'Change behaviour and appearance.', how: 'Click to open.' },
  { selector: '#help-tour-btn', title: 'Guided tour', shortcut: 'F1',
    what: 'A short walkthrough of the app.', why: 'The quickest way to learn the layout.', how: 'Click, then follow the steps.' },
  { selector: '#sidebar-toggle-btn', title: 'Hide sidebar', shortcut: 'Ctrl+\\',
    what: 'Hides this panel.', why: 'More room for the tool you are using.',
    how: 'Click, or press the shortcut. Use the arrow at the left edge to bring it back.' },
  { selector: '#sidebar-hints-btn', title: 'What are these buttons?',
    what: 'Opens a list explaining every pinned button.', why: 'So nothing here is a mystery.', how: 'Click to open.' },
  { selector: '#sidebar-resizer', title: 'Resize sidebar',
    what: 'The divider between sidebar and tool.', why: 'Make tool names fit or give the tool more room.',
    how: 'Drag, or focus it and use the arrow keys. Double-click resets.' },
  { selector: '.version-badge', title: 'Version',
    what: 'The interface generation, not the package version.', why: 'Helpful in bug reports.', how: 'Informational only.' },
  { selector: '#tool-search', title: 'Search tools', shortcut: '/',
    what: 'Filters tools by name, category and tag.', why: 'Quicker than scrolling.',
    how: 'Press / anywhere, type, use ↑ ↓, press Enter to open.' },
  { selector: '[data-v10-action="resume"]', title: 'Resume', shortcut: 'Ctrl+Shift+1',
    what: 'Reopens the tool you used last.', why: 'Pick up where you left off.', how: 'Click.' },
  { selector: '[data-v10-action="palette"]', title: 'Find tool', shortcut: 'Ctrl+K',
    what: 'Command palette: searches tools and actions together.', why: 'Keyboard-only access to everything.', how: 'Type, then Enter.' },
  { selector: '[data-v10-action="compact"]', title: 'Compact sidebar', shortcut: 'Ctrl+Shift+E',
    what: 'Uses a narrower sidebar without the recents block.', why: 'Quick way to a slimmer layout.',
    how: 'Click to toggle. Dragging the divider sets your own width.' },
  { selector: '.getting-started-close', title: 'Hide Start Here', what: 'Dismisses the onboarding panel.', why: 'You no longer need it.', how: 'Click. It stays hidden.' },
  { selector: '[data-action="tour"]', title: 'Guided tour', shortcut: 'F1', what: 'Walkthrough of the app.', why: 'Fastest way to learn it.', how: 'Click.' },
  { selector: '[data-action="palette"]', title: 'Command palette', shortcut: 'Ctrl+K', what: 'Searches tools and actions.', why: 'Fastest way to reach any tool.', how: 'Click or press Ctrl+K.' },
  { selector: '[data-action="tool"]', title: 'Try a tool', what: 'Opens the first tool.', why: 'A safe way to see how tools behave.', how: 'Click.' },
];

export function findHint(el) {
  if (!el?.closest) return null;
  for (const hint of PINNED_HINTS) {
    const match = el.closest(hint.selector);
    if (match) return { hint, el: match };
  }
  return null;
}

export function hintHtml(h) {
  return `<strong>${escapeHtml(h.title)}</strong>${h.shortcut ? `<kbd>${escapeHtml(h.shortcut)}</kbd>` : ''}`
    + `<p><b>What:</b> ${escapeHtml(h.what)}</p>`
    + `<p><b>Why:</b> ${escapeHtml(h.why)}</p>`
    + `<p><b>How:</b> ${escapeHtml(h.how)}</p>`;
}

// ---------------------------------------------------------------- hint card
let card = null;
let showTimer = 0;
let currentEl = null;

function ensureCard() {
  if (card) return card;
  card = document.createElement('div');
  card.id = 'sidebar-hint';
  card.setAttribute('role', 'tooltip');
  card.hidden = true;
  document.body.appendChild(card);
  return card;
}

/** Remove native/CSS tooltips on a control so only the explainer card shows. */
function strip(el) {
  el.removeAttribute('title');
  el.removeAttribute('data-tooltip');
  el.removeAttribute('interestfor');
}

function place(el) {
  const c = ensureCard();
  const r = el.getBoundingClientRect();
  c.style.left = '0px';
  c.style.top = '0px';
  c.hidden = false;
  const cw = c.offsetWidth;
  const ch = c.offsetHeight;
  let left = r.right + 10;
  if (left + cw > window.innerWidth - 8) left = Math.max(8, r.left - cw - 10);
  if (left < 8 || r.left < 8 + cw && left === r.right + 10) left = Math.max(8, Math.min(left, window.innerWidth - cw - 8));
  const top = Math.max(8, Math.min(r.top + r.height / 2 - ch / 2, window.innerHeight - ch - 8));
  c.style.left = `${left}px`;
  c.style.top = `${top}px`;
}

function show(el, hint) {
  const c = ensureCard();
  c.innerHTML = hintHtml(hint);
  currentEl = el;
  if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', hint.title);
  el.setAttribute('aria-describedby', 'sidebar-hint');
  place(el);
}

export function hideHint() {
  clearTimeout(showTimer);
  if (card) card.hidden = true;
  currentEl?.removeAttribute('aria-describedby');
  currentEl = null;
}

function onEnter(event) {
  // Touch has no hover, and a programmatic focus (opening the drawer) is not a request for help.
  if (event.type !== 'focusin' && window.matchMedia('(hover: none)').matches) return;
  if (event.type === 'focusin' && !event.target.matches?.(':focus-visible')) return;
  const found = findHint(event.target);
  if (!found) return;
  strip(found.el);
  clearTimeout(showTimer);
  showTimer = setTimeout(() => show(found.el, found.hint), event.type === 'focusin' ? 0 : 350);
}

function onLeave(event) {
  const found = findHint(event.target);
  if (found && !found.el.contains(event.relatedTarget)) hideHint();
}

// ------------------------------------------------------------ show / hide
export function isSidebarHidden() {
  return document.body.classList.contains('sidebar-hidden');
}

/** Narrow viewports use the sidebar as a slide-in drawer; its state is never persisted. */
const narrowQuery = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(max-width: 900px)') : null;
export function isNarrow() { return Boolean(narrowQuery?.matches); }

export function setSidebarHidden(hidden, { persist = true } = {}) {
  document.body.classList.toggle('sidebar-hidden', hidden);
  if (persist && !isNarrow()) {
    try { localStorage.setItem(HIDDEN_KEY, hidden ? 'true' : 'false'); } catch { /* storage unavailable */ }
  }
  const toggle = document.getElementById('sidebar-toggle-btn');
  if (toggle) toggle.setAttribute('aria-expanded', String(!hidden));
  const reveal = document.getElementById('sidebar-reveal');
  if (reveal) reveal.hidden = !hidden;
  hideHint();
}

export function toggleSidebar() {
  // Focus mode is the old "slim rail"; treat it as hidden so one key always does the obvious thing.
  if (document.body.classList.contains('focus-mode')) {
    document.body.classList.remove('focus-mode');
    try { localStorage.setItem('devchef-focus-mode', 'false'); } catch { /* ignore */ }
    setSidebarHidden(false);
    return;
  }
  setSidebarHidden(!isSidebarHidden());
}

/** Make sure the sidebar is visible, e.g. before focusing its search box. */
export function revealSidebar() {
  if (isSidebarHidden()) setSidebarHidden(false);
}

// ------------------------------------------------------------------ resize
export function clampWidth(px) {
  const max = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.floor(window.innerWidth * 0.6)));
  return Math.round(Math.min(max, Math.max(SIDEBAR_MIN, Number(px) || SIDEBAR_DEFAULT)));
}

export function setSidebarWidth(px, { persist = true } = {}) {
  const w = clampWidth(px);
  document.documentElement.style.setProperty('--sidebar-w', `${w}px`);
  const handle = document.getElementById('sidebar-resizer');
  if (handle) {
    handle.setAttribute('aria-valuenow', String(w));
    handle.setAttribute('aria-valuemin', String(SIDEBAR_MIN));
    handle.setAttribute('aria-valuemax', String(SIDEBAR_MAX));
  }
  if (persist) {
    try { localStorage.setItem(WIDTH_KEY, String(w)); } catch { /* storage unavailable */ }
  }
  return w;
}

function currentWidth() {
  // The CSS variable, not the box: the box lags behind while a width transition runs.
  const w = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w'));
  return Number.isFinite(w) ? w : SIDEBAR_DEFAULT;
}

function setupResizer() {
  const app = document.getElementById('app');
  const sidebar = document.getElementById('sidebar');
  if (!app || !sidebar || document.getElementById('sidebar-resizer')) return;

  const handle = document.createElement('div');
  handle.id = 'sidebar-resizer';
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-orientation', 'vertical');
  handle.setAttribute('aria-label', 'Resize sidebar');
  handle.tabIndex = 0;
  sidebar.insertAdjacentElement('afterend', handle);

  let startX = 0;
  let startW = 0;

  const move = (e) => setSidebarWidth(startW + e.clientX - startX);
  const up = (e) => {
    handle.releasePointerCapture?.(e.pointerId);
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', up);
    handle.removeEventListener('pointercancel', up);
    document.body.classList.remove('sidebar-resizing');
  };

  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    document.body.classList.remove('sidebar-compact'); // a dragged width replaces the compact preset
    startX = e.clientX;
    startW = currentWidth();
    handle.setPointerCapture?.(e.pointerId);
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
    document.body.classList.add('sidebar-resizing');
    hideHint();
  });

  handle.addEventListener('dblclick', () => setSidebarWidth(SIDEBAR_DEFAULT));

  handle.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 40 : 10;
    let w = null;
    if (e.key === 'ArrowLeft') w = currentWidth() - step;
    else if (e.key === 'ArrowRight') w = currentWidth() + step;
    else if (e.key === 'Home') w = SIDEBAR_MIN;
    else if (e.key === 'End') w = SIDEBAR_MAX;
    else if (e.key === 'Enter') w = SIDEBAR_DEFAULT;
    if (w === null) return;
    e.preventDefault();
    document.body.classList.remove('sidebar-compact');
    setSidebarWidth(w);
  });
}

function setupToggleButtons() {
  const actions = document.querySelector('#sidebar .header-actions');
  if (actions && !document.getElementById('sidebar-toggle-btn')) {
    const hide = document.createElement('button');
    hide.id = 'sidebar-toggle-btn';
    hide.type = 'button';
    hide.className = 'icon-btn';
    hide.setAttribute('aria-controls', 'sidebar');
    hide.setAttribute('aria-expanded', 'true');
    hide.textContent = '◀';
    hide.addEventListener('click', () => toggleSidebar());
    actions.appendChild(hide);

    const help = document.createElement('button');
    help.id = 'sidebar-hints-btn';
    help.type = 'button';
    help.className = 'icon-btn';
    help.textContent = '?';
    help.addEventListener('click', showHintsDialog);
    actions.appendChild(help);
  }

  if (!document.getElementById('sidebar-reveal')) {
    const reveal = document.createElement('button');
    reveal.id = 'sidebar-reveal';
    reveal.type = 'button';
    reveal.hidden = true;
    reveal.setAttribute('aria-label', 'Show sidebar');
    reveal.title = 'Show sidebar (Ctrl+\\)';
    reveal.textContent = '▶';
    reveal.addEventListener('click', () => {
      document.body.classList.remove('focus-mode');
      try { localStorage.setItem('devchef-focus-mode', 'false'); } catch { /* ignore */ }
      setSidebarHidden(false);
    });
    document.body.appendChild(reveal);
  }
}

// --------------------------------------------------------------- legend
function showHintsDialog() {
  let dialog = document.getElementById('sidebar-hints-dialog');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'sidebar-hints-dialog';
    dialog.className = 'sidebar-hints-dialog';
    const rows = PINNED_HINTS
      .filter((h) => !h.selector.startsWith('.getting-started') && !h.selector.startsWith('[data-action'))
      .map((h) => `<li>${hintHtml(h)}</li>`).join('');
    dialog.innerHTML = `<form method="dialog"><header><h2>Sidebar guide</h2>`
      + `<button value="close" aria-label="Close">✕</button></header></form><ul>${rows}</ul>`;
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
    document.body.appendChild(dialog);
  }
  dialog.showModal();
}

// ------------------------------------------------------------------ drawer
function setupDrawer(desktopHidden) {
  const stored = desktopHidden;
  if (!document.getElementById('sidebar-backdrop')) {
    const backdrop = document.createElement('div');
    backdrop.id = 'sidebar-backdrop';
    backdrop.addEventListener('click', () => setSidebarHidden(true, { persist: false }));
    document.body.appendChild(backdrop);
  }
  const apply = () => {
    const narrow = isNarrow();
    document.body.classList.toggle('sidebar-narrow', narrow);
    const reveal = document.getElementById('sidebar-reveal');
    if (reveal) {
      reveal.textContent = narrow ? '☰' : '▶';
      reveal.setAttribute('aria-label', narrow ? 'Open menu' : 'Show sidebar');
    }
    // Entering drawer mode closes it; leaving it restores the saved desktop preference.
    let saved = stored;
    try { saved = localStorage.getItem(HIDDEN_KEY) === 'true'; } catch { /* storage unavailable */ }
    setSidebarHidden(narrow ? true : saved, { persist: false });
  };
  narrowQuery?.addEventListener('change', apply);
  apply();

  const sidebar = document.getElementById('sidebar');
  sidebar?.addEventListener('click', (e) => {
    if (isNarrow() && e.target.closest('.tool-item, .recent-tool-item')) {
      setSidebarHidden(true, { persist: false });
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isNarrow() && !isSidebarHidden() && !document.querySelector('dialog[open]')) {
      setSidebarHidden(true, { persist: false });
    }
  });
}

// ------------------------------------------------------------------ init
export function initSidebarUx({ register } = {}) {
  let width = SIDEBAR_DEFAULT;
  let hidden = false;
  try {
    width = Number(localStorage.getItem(WIDTH_KEY)) || SIDEBAR_DEFAULT;
    hidden = localStorage.getItem(HIDDEN_KEY) === 'true';
  } catch { /* storage unavailable */ }

  setupResizer();
  setupToggleButtons();
  setupDrawer(hidden);
  setSidebarWidth(width, { persist: false });
  setSidebarHidden(isNarrow() ? true : hidden, { persist: false });

  const sidebar = document.getElementById('sidebar');
  if (sidebar && !sidebar.dataset.hintsBound) {
    sidebar.dataset.hintsBound = '1';
    sidebar.addEventListener('mouseover', onEnter);
    sidebar.addEventListener('mouseout', onLeave);
    sidebar.addEventListener('focusin', onEnter);
    sidebar.addEventListener('focusout', onLeave);
    sidebar.addEventListener('click', hideHint);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideHint(); });
  }
  // Strip native tooltips from controls that exist now; later ones are stripped on first hover.
  document.querySelectorAll('#sidebar button, #sidebar input').forEach((el) => {
    if (findHint(el)) strip(el);
  });

  window.addEventListener('resize', () => setSidebarWidth(currentWidth(), { persist: false }));

  register?.({
    id: 'app.toggle-sidebar', combo: 'Ctrl+\\', description: 'Show or hide the sidebar',
    group: 'View', handler: () => toggleSidebar(), allowInInput: true,
  });
}
