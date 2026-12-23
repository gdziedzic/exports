/**
 * Shared icon set: 24px stroke icons that inherit currentColor.
 * Replaces the emoji glyphs previously used for header buttons.
 */
const PATHS = {
  focus: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
  save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  snapshots: '<rect x="3" y="7" width="18" height="13" rx="2"/><circle cx="12" cy="13.5" r="3.5"/><path d="M8 7l1.5-3h5L16 7"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17v.01"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  flow: '<rect x="3" y="4" width="6" height="5" rx="1"/><rect x="15" y="15" width="6" height="5" rx="1"/><path d="M6 9v4a2 2 0 0 0 2 2h7"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  tour: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  bug: '<rect x="8" y="8" width="8" height="11" rx="4"/><path d="M9 8a3 3 0 0 1 6 0M4 13h4M16 13h4M5 19l3-2M19 19l-3-2M5 7l3 2M19 7l-3 2"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
};

export function icon(name, size = 16) {
  const body = PATHS[name];
  if (!body) return '';
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

const HEADER_ICONS = {
  'clarity-toggle-btn': 'focus',
  'save-snapshot-btn': 'save',
  'manage-snapshots-btn': 'snapshots',
  'sidebar-toggle-btn': 'sidebar',
  'sidebar-reveal': 'sidebar',
  'sidebar-hints-btn': 'help',
  'quick-actions-btn': 'bolt',
  'flow-canvas-btn': 'flow',
  'settings-btn': 'settings',
  'help-tour-btn': 'tour',
};

function label(btn) {
  if (btn.getAttribute('aria-label')) return;
  const text = (btn.getAttribute('data-tooltip') || btn.title || '').replace(/\s*\(.*\)\s*$/, '');
  if (text) btn.setAttribute('aria-label', text);
}

export function setThemeIcon(theme) {
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.innerHTML = icon(theme === 'light' ? 'moon' : 'sun');
}

/** Swap emoji/text glyphs in the sidebar chrome for SVG icons. Safe to call repeatedly. */
export function applyIcons() {
  for (const [id, name] of Object.entries(HEADER_ICONS)) {
    const btn = document.getElementById(id);
    if (!btn) continue;
    label(btn);
    if (!btn.querySelector('svg')) btn.innerHTML = icon(name);
  }
  const theme = document.documentElement.getAttribute('data-theme') || document.body.getAttribute('data-theme') || 'light';
  const themeBtn = document.getElementById('theme-toggle');
  if (themeBtn) { label(themeBtn); if (!themeBtn.querySelector('svg')) setThemeIcon(theme); }
  const fab = document.querySelector('#quick-panel-fab .fab-icon');
  if (fab && !fab.querySelector('svg')) fab.innerHTML = icon('bolt', 20);
  const dbg = document.querySelector('.console-toggle-btn');
  if (dbg && !dbg.querySelector('svg')) { dbg.innerHTML = icon('bug', 16); label(dbg); }
  const search = document.querySelector('.search-box .search-icon');
  if (search && !search.querySelector('svg')) search.innerHTML = icon('search', 15);
}
