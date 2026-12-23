/**
 * DevChef Web Components Library
 *
 * Reusable UI components for DevChef tools with modern CSS animations,
 * @starting-style entry transitions, color-mix() theming, and CSS spinners.
 *
 * @version 2.0.0
 */

// =============================================================================
// Base Component Class
// =============================================================================

import { escapeHtml, readFileAsText } from './tool-utils.js';

class DevChefComponent extends HTMLElement {
  constructor() {
    super();
    this._internals = {};
  }

  getThemeVars() {
    return getComputedStyle(document.documentElement);
  }

  emit(eventName, detail = {}) {
    this.dispatchEvent(new CustomEvent(eventName, {
      detail,
      bubbles: true,
      composed: true
    }));
  }

  $(selector) {
    return this.querySelector(selector);
  }

  $$(selector) {
    return this.querySelectorAll(selector);
  }
}

const escapeMarkup = escapeHtml;

const COMPATIBLE_INPUT_TYPES = new Set([
  'text',
  'number',
  'email',
  'url',
  'search',
  'password',
  'date',
  'time',
  'datetime-local'
]);

const SHARED_CONTROL_SELECTOR = [
  'tool-button',
  'tool-input',
  'tool-textarea',
  'tool-select',
  'tool-file-input',
  'tool-status',
  'tool-checkbox',
  'tool-radio-group',
  'tool-tabs',
  'tool-chips',
  'tool-dialog'
].join(',');

const LEGACY_CONTROL_PRESERVE_SELECTOR = '[data-preserve-legacy-controls]';

function reflectBooleanAttribute(element, name, value) {
  if (value) {
    element.setAttribute(name, '');
  } else {
    element.removeAttribute(name);
  }
}

function copyAttributes(source, target, excluded = new Set()) {
  Array.from(source.attributes).forEach(attr => {
    if (excluded.has(attr.name)) return;
    target.setAttribute(attr.name, attr.value);
  });
}

function extractButtonParts(label) {
  const text = (label || '').trim().replace(/\s+/g, ' ');
  const match = text.match(/^([^\p{L}\p{N}]+)\s+(.*)$/u);
  if (!match) {
    return { icon: '', label: text || 'Button' };
  }

  return {
    icon: match[1].trim(),
    label: match[2].trim() || text || 'Button'
  };
}

function getSelectOptions(select) {
  return Array.from(select.options || []).map(option => ({
    value: option.value,
    label: option.textContent,
    disabled: option.disabled
  }));
}

function createReplacement(tagName, source, configure, excluded = []) {
  const replacement = document.createElement(tagName);
  copyAttributes(source, replacement, new Set(excluded));
  configure?.(replacement, source);
  source.replaceWith(replacement);
  return replacement;
}

export function analyzeSharedControlUsage(root) {
  const scope = root instanceof HTMLTemplateElement ? root.content : root;
  const counts = {
    shared: {
      button: scope.querySelectorAll('tool-button').length,
      input: scope.querySelectorAll('tool-input').length,
      textarea: scope.querySelectorAll('tool-textarea').length,
      select: scope.querySelectorAll('tool-select').length,
      fileInput: scope.querySelectorAll('tool-file-input').length,
      status: scope.querySelectorAll('tool-status').length
    },
    legacy: {
      button: 0,
      input: 0,
      textarea: 0,
      select: 0
    }
  };

  scope.querySelectorAll('button').forEach(button => {
    if (!button.closest(SHARED_CONTROL_SELECTOR)) {
      counts.legacy.button += 1;
    }
  });

  scope.querySelectorAll('textarea').forEach(textarea => {
    if (!textarea.closest(SHARED_CONTROL_SELECTOR)) {
      counts.legacy.textarea += 1;
    }
  });

  scope.querySelectorAll('select').forEach(select => {
    if (!select.closest(SHARED_CONTROL_SELECTOR)) {
      counts.legacy.select += 1;
    }
  });

  scope.querySelectorAll('input').forEach(input => {
    if (input.closest(SHARED_CONTROL_SELECTOR)) return;
    const type = (input.getAttribute('type') || 'text').toLowerCase();
    if (COMPATIBLE_INPUT_TYPES.has(type)) {
      counts.legacy.input += 1;
    }
  });

  return counts;
}

export function upgradeLegacyControls(root) {
  if (!root?.querySelectorAll) return;

  root.querySelectorAll('textarea').forEach(textarea => {
    if (textarea.closest(SHARED_CONTROL_SELECTOR)) return;
    if (textarea.closest(LEGACY_CONTROL_PRESERVE_SELECTOR)) return;

    createReplacement('tool-textarea', textarea, replacement => {
      if (!replacement.hasAttribute('rows') && textarea.rows) {
        replacement.setAttribute('rows', String(textarea.rows));
      }
      if (textarea.readOnly) {
        replacement.setAttribute('readonly', '');
      }
      if (textarea.value && !replacement.hasAttribute('value')) {
        replacement.setAttribute('value', textarea.value);
      }
      if (
        textarea.classList.contains('schema-input') ||
        textarea.classList.contains('command-input') ||
        textarea.classList.contains('natural-input') ||
        textarea.classList.contains('tool-textarea') ||
        textarea.id === 'input' ||
        textarea.id === 'output'
      ) {
        replacement.setAttribute('monospace', '');
      }
    }, ['rows']);
  });

  root.querySelectorAll('input').forEach(input => {
    if (input.closest(SHARED_CONTROL_SELECTOR)) return;
    if (input.closest(LEGACY_CONTROL_PRESERVE_SELECTOR)) return;

    const type = (input.getAttribute('type') || 'text').toLowerCase();
    if (!COMPATIBLE_INPUT_TYPES.has(type)) return;

    createReplacement('tool-input', input, replacement => {
      replacement.setAttribute('type', type);
      if (input.readOnly) {
        replacement.setAttribute('readonly', '');
      }
      if (input.value && !replacement.hasAttribute('value')) {
        replacement.setAttribute('value', input.value);
      }
    }, ['readonly']);
  });

  root.querySelectorAll('input[type="checkbox"]').forEach(input => {
    if (input.closest(SHARED_CONTROL_SELECTOR)) return;
    if (input.closest(LEGACY_CONTROL_PRESERVE_SELECTOR)) return;

    createReplacement('tool-checkbox', input, replacement => {
      replacement.removeAttribute('type');
      if (input.checked) replacement.setAttribute('checked', '');
      if (input.getAttribute('role') === 'switch') replacement.setAttribute('switch', '');
    });
  });

  root.querySelectorAll('select').forEach(select => {
    if (select.closest(SHARED_CONTROL_SELECTOR)) return;
    if (select.closest(LEGACY_CONTROL_PRESERVE_SELECTOR)) return;
    if (select.multiple) return;

    createReplacement('tool-select', select, replacement => {
      replacement.setAttribute('options', JSON.stringify(getSelectOptions(select)));
      if (select.value) {
        replacement.setAttribute('value', select.value);
      }
      const placeholderOption = Array.from(select.options).find(option => option.disabled && !option.value);
      if (placeholderOption) {
        replacement.setAttribute('placeholder', placeholderOption.textContent.trim());
      }
    }, ['multiple']);
  });

  root.querySelectorAll('button').forEach(button => {
    if (button.closest(SHARED_CONTROL_SELECTOR)) return;
    if (button.closest('tool-file-input')) return;
    if (button.closest(LEGACY_CONTROL_PRESERVE_SELECTOR)) return;

    createReplacement('tool-button', button, replacement => {
      const { icon, label } = extractButtonParts(button.textContent);
      replacement.setAttribute('label', label);
      if (icon) {
        replacement.setAttribute('icon', icon);
      }
      if (button.disabled) {
        replacement.setAttribute('disabled', '');
      }

      const variant = button.classList.contains('secondary') || button.classList.contains('secondary-action')
        ? 'secondary'
        : button.classList.contains('danger')
          ? 'danger'
          : button.classList.contains('success')
            ? 'success'
            : 'primary';
      replacement.setAttribute('variant', variant);
    }, ['type', 'disabled']);
  });
}

// =============================================================================
// 1. ToolButton
// =============================================================================

/**
 * Smart button with states, variants, CSS spinner, and ripple effect.
 *
 * @element tool-button
 * @attr {string} variant - primary | secondary | danger | success
 * @attr {string} label   - Button text
 * @attr {string} icon    - Optional leading icon (emoji / text)
 * @attr {boolean} disabled
 * @attr {boolean} loading - Shows CSS spinner, disables click
 * @fires tool-click
 *
 * @example
 * <tool-button variant="primary" label="Copy" icon="📋"></tool-button>
 */
class ToolButton extends DevChefComponent {
  static get observedAttributes() {
    return ['variant', 'label', 'disabled', 'loading', 'icon'];
  }

  constructor() {
    super();
    this._clickHandler = this._handleClick.bind(this);
  }

  connectedCallback() {
    this.render();
    this._attachEventListeners();
  }

  disconnectedCallback() {
    this._detachEventListeners();
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue !== newValue) this.render();
  }

  render() {
    const variant  = this.getAttribute('variant') || 'primary';
    const label    = this.getAttribute('label')   || 'Button';
    const disabled = this.hasAttribute('disabled');
    const loading  = this.hasAttribute('loading');
    const icon     = this.getAttribute('icon')    || '';

    const cls = variant === 'primary' ? 'tool-btn' : `tool-btn ${escapeMarkup(variant)}`;

    this.innerHTML = `
      <button class="${cls}" ${disabled || loading ? 'disabled' : ''} aria-busy="${loading}">
        ${loading ? '<span class="btn-spinner" aria-hidden="true"></span>' : ''}
        ${icon && !loading ? `<span class="icon" aria-hidden="true">${escapeMarkup(icon)}</span>` : ''}
        <span class="label">${escapeMarkup(label)}</span>
      </button>
    `;
  }

  // The click listener lives on the host (not the inner <button>) because
  // render() replaces the button whenever label/loading/disabled change.
  _attachEventListeners() {
    if (this._clickListenerAttached) return;
    this._clickListenerAttached = true;
    this.addEventListener('click', this._clickHandler);
  }

  _detachEventListeners() {
    this._clickListenerAttached = false;
    this.removeEventListener('click', this._clickHandler);
  }

  _handleClick(e) {
    if (!(e.target instanceof Element) || !e.target.closest('button')) return;
    if (!this.hasAttribute('disabled') && !this.hasAttribute('loading')) {
      this.emit('tool-click', { originalEvent: e });
    }
  }

  // Public API
  setLoading(isLoading) {
    isLoading ? this.setAttribute('loading', '') : this.removeAttribute('loading');
  }

  setDisabled(isDisabled) {
    isDisabled ? this.setAttribute('disabled', '') : this.removeAttribute('disabled');
  }

  setLabel(label) {
    this.setAttribute('label', label);
  }

  click() { this.$('button')?.click(); }
  focus() { this.$('button')?.focus(); }
  blur() { this.$('button')?.blur(); }

  get disabled() { return this.hasAttribute('disabled'); }
  set disabled(value) { this.setDisabled(Boolean(value)); }

  get value() { return this.getAttribute('label') || ''; }
  set value(label) { this.setLabel(label); }
}

// =============================================================================
// 2. ToolTextarea
// =============================================================================

/**
 * Enhanced textarea with field-sizing, autoresize, and monospace mode.
 *
 * @element tool-textarea
 * @attr {string}  placeholder
 * @attr {number}  rows         - Minimum rows (default 6)
 * @attr {boolean} monospace
 * @attr {boolean} readonly
 * @attr {boolean} autoresize   - JS fallback for browsers without field-sizing
 * @fires input, change
 *
 * @example
 * <tool-textarea placeholder="Paste JSON..." monospace autoresize></tool-textarea>
 */
class ToolTextarea extends DevChefComponent {
  static get observedAttributes() {
    return ['placeholder', 'rows', 'monospace', 'readonly', 'autoresize', 'value'];
  }

  connectedCallback() {
    this.render();
    this._attachEventListeners();
  }

  disconnectedCallback() {
    this._detachEventListeners();
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) return;
    const ta = this.$('textarea');
    if (!ta) { this.render(); return; }

    if (name === 'value') {
      ta.value = newValue || '';
      this._maybeResize(ta);
    } else {
      this.render();
    }
  }

  render() {
    const placeholder = this.getAttribute('placeholder') || '';
    const rows        = this.getAttribute('rows')        || '6';
    const monospace   = this.hasAttribute('monospace');
    const readonly    = this.hasAttribute('readonly');
    // Keep what the user typed when only a presentation attribute changes.
    const existing = this.$('textarea');
    const value    = existing ? existing.value : (this.getAttribute('value') || '');

    this.innerHTML = `
      <textarea
        class="tool-textarea${monospace ? ' monospace' : ''}"
        placeholder="${escapeMarkup(placeholder)}"
        rows="${escapeMarkup(rows)}"
        ${readonly ? 'readonly' : ''}
        spellcheck="false"
        autocomplete="off"
        autocorrect="off"
      ></textarea>
    `;
    this.$('textarea').value = value;
    this._attachEventListeners();
  }

  _attachEventListeners() {
    const ta = this.$('textarea');
    if (!ta || ta === this._boundTextarea) return;
    this._boundTextarea = ta;

    ta.addEventListener('input',  this._handleInput.bind(this));
    ta.addEventListener('change', this._handleChange.bind(this));

    if (this.hasAttribute('autoresize')) {
      ta.addEventListener('input', () => this._maybeResize(ta));
      this._maybeResize(ta);
    }
  }

  _detachEventListeners() {}

  _handleInput(e)  { this.emit('input',  { value: e.target.value }); }
  _handleChange(e) { this.emit('change', { value: e.target.value }); }

  _maybeResize(ta) {
    // field-sizing: content handles this natively; JS fallback for older browsers
    if (CSS.supports('field-sizing', 'content')) return;
    ta.style.height = 'auto';
    ta.style.height = ta.scrollHeight + 'px';
  }

  // Public API
  getValue()      { return this.$('textarea')?.value ?? ''; }
  setValue(value) {
    const ta = this.$('textarea');
    if (!ta) return;
    ta.value = value;
    this._maybeResize(ta);
    this.emit('change', { value });
  }
  clear()  { this.setValue(''); }
  focus()  { this.$('textarea')?.focus(); }
  blur()   { this.$('textarea')?.blur(); }
  select() { this.$('textarea')?.select(); }

  get value() { return this.getValue(); }
  set value(value) { this.setValue(value); }

  get readOnly() { return this.hasAttribute('readonly'); }
  set readOnly(value) { reflectBooleanAttribute(this, 'readonly', value); }

  get placeholder() { return this.getAttribute('placeholder') || ''; }
  set placeholder(value) { this.setAttribute('placeholder', value || ''); }

  get rows() { return Number(this.getAttribute('rows') || 6); }
  set rows(value) { this.setAttribute('rows', String(value)); }
}

// =============================================================================
// 3. ToolInput
// =============================================================================

/**
 * Enhanced text input with validation support.
 *
 * @element tool-input
 * @attr {string}  placeholder
 * @attr {string}  type      - text | number | email | url | search | password
 * @attr {string}  value
 * @attr {boolean} readonly
 * @attr {string}  pattern   - Regex validation pattern
 * @fires input, change
 */
class ToolInput extends DevChefComponent {
  static get observedAttributes() {
    return ['placeholder', 'type', 'value', 'readonly', 'pattern'];
  }

  connectedCallback() {
    this.render();
    this._attachEventListeners();
  }

  disconnectedCallback() {}

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) return;
    const inp = this.$('input');
    if (name === 'value' && inp) {
      inp.value = newValue || '';
    } else {
      this.render();
    }
  }

  render() {
    const placeholder = this.getAttribute('placeholder') || '';
    const type        = this.getAttribute('type')        || 'text';
    const existing    = this.$('input');
    const value       = existing ? existing.value : (this.getAttribute('value') || '');
    const readonly    = this.hasAttribute('readonly');
    const pattern     = this.getAttribute('pattern')     || '';

    this.innerHTML = `
      <input
        type="${escapeMarkup(type)}"
        class="tool-input"
        placeholder="${escapeMarkup(placeholder)}"
        ${readonly  ? 'readonly'          : ''}
        ${pattern   ? `pattern="${escapeMarkup(pattern)}"` : ''}
        autocomplete="off"
      />
    `;
    this.$('input').value = value;
    this._attachEventListeners();
  }

  _attachEventListeners() {
    const inp = this.$('input');
    if (!inp || inp === this._boundInput) return;
    this._boundInput = inp;
    inp.addEventListener('input',  e => this.emit('input',  { value: e.target.value }));
    inp.addEventListener('change', e => this.emit('change', { value: e.target.value }));
  }

  // Public API
  getValue()      { return this.$('input')?.value ?? ''; }
  setValue(value) {
    const inp = this.$('input');
    if (!inp) return;
    inp.value = value;
    this.emit('change', { value });
  }
  clear()    { this.setValue(''); }
  focus()    { this.$('input')?.focus(); }
  blur()     { this.$('input')?.blur(); }
  select()   { this.$('input')?.select?.(); }
  isValid()  { return this.$('input')?.checkValidity() ?? true; }

  get value() { return this.getValue(); }
  set value(value) { this.setValue(value); }

  get type() { return this.getAttribute('type') || 'text'; }
  set type(value) { this.setAttribute('type', value || 'text'); }

  get readOnly() { return this.hasAttribute('readonly'); }
  set readOnly(value) { reflectBooleanAttribute(this, 'readonly', value); }

  get placeholder() { return this.getAttribute('placeholder') || ''; }
  set placeholder(value) { this.setAttribute('placeholder', value || ''); }
}

// =============================================================================
// 4. ToolSelect
// =============================================================================

/**
 * Enhanced select dropdown with custom arrow styling.
 *
 * @element tool-select
 * @attr {string} options     - JSON: [{value, label}, ...]
 * @attr {string} value       - Selected value
 * @attr {string} placeholder - Empty placeholder option
 * @fires change
 */
class ToolSelect extends DevChefComponent {
  constructor() {
    super();
    this._observer = null;
    this._syncingFromMarkup = false;
  }

  static get observedAttributes() {
    return ['options', 'value', 'placeholder'];
  }

  connectedCallback() {
    this.render();
    this._attachEventListeners();
    this._observeMarkup();
  }

  disconnectedCallback() {
    this._observer?.disconnect();
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue !== newValue) this.render();
  }

  render() {
    const placeholder = this.getAttribute('placeholder') || '';
    const value       = this.getAttribute('value')       || '';
    let options = [];

    try {
      const raw = this.getAttribute('options');
      if (raw) options = JSON.parse(raw);
    } catch (e) {
      console.error('ToolSelect: invalid options JSON', e);
    }

    this.innerHTML = `
      <select class="tool-select">
        ${placeholder ? `<option value="" disabled ${!value ? 'selected' : ''}>${escapeMarkup(placeholder)}</option>` : ''}
        ${options.map(o => `
          <option value="${escapeMarkup(o.value)}" ${o.value === value ? 'selected' : ''}>
            ${escapeMarkup(o.label ?? o.value)}
          </option>
        `).join('')}
      </select>
    `;
  }

  _attachEventListeners() {
    // Delegated on the host so the listener survives render() (which replaces
    // the inner <select>). Attached once.
    if (this._changeListenerAttached) return;
    this._changeListenerAttached = true;

    this.addEventListener('change', e => {
      // Our own re-dispatched event (target is the host) - nothing to do.
      if (e.target === this) return;
      if (!(e.target instanceof HTMLSelectElement)) return;

      // Replace the native event with a single component event so listeners
      // don't fire twice.
      e.stopImmediatePropagation();
      const value = e.target.value;
      this.setAttribute('value', value);
      this.emit('change', { value });
    });
  }

  _observeMarkup() {
    if (this._observer) return;

    this._observer = new MutationObserver(() => {
      if (this._syncingFromMarkup) return;
      const hasDirectOptions = Array.from(this.children).some(child => {
        return child.tagName === 'OPTION' || child.tagName === 'OPTGROUP';
      });

      if (!hasDirectOptions) return;

      this._syncingFromMarkup = true;
      const tempSelect = document.createElement('select');
      tempSelect.innerHTML = this.innerHTML;
      this.setAttribute('options', JSON.stringify(getSelectOptions(tempSelect)));
      this.setAttribute('value', tempSelect.value || '');
      this.render();
      this._attachEventListeners();
      this._syncingFromMarkup = false;
    });

    this._observer.observe(this, { childList: true });
  }

  // Public API
  getValue()        { return this.$('select')?.value ?? ''; }
  setValue(value)   {
    const sel = this.$('select');
    if (!sel) return;
    const next = value == null ? '' : String(value);
    const changed = sel.value !== next || this.getAttribute('value') !== next;
    sel.value = next;
    this.setAttribute('value', next);
    // Only notify on a real change: a change handler that writes the same
    // value back must not re-trigger itself (infinite recursion).
    if (changed) this.emit('change', { value: next });
  }
  setOptions(opts)  { this.setAttribute('options', JSON.stringify(opts)); }
  focus()           { this.$('select')?.focus(); }
  blur()            { this.$('select')?.blur(); }

  get value() { return this.getValue(); }
  set value(value) { this.setValue(value); }

  get disabled() { return this.$('select')?.disabled ?? false; }
  set disabled(value) {
    const select = this.$('select');
    if (select) {
      select.disabled = Boolean(value);
    }
  }

  get options() { return this.$('select')?.options ?? []; }
  get selectedIndex() { return this.$('select')?.selectedIndex ?? -1; }
}

// =============================================================================
// 5. ToolFileInput
// =============================================================================

/**
 * File input with drag-drop support and visual drag-over feedback.
 *
 * @element tool-file-input
 * @attr {string}  accept   - Accepted MIME / extension types
 * @attr {boolean} multiple
 * @attr {string}  label    - Button label
 * @fires file-loaded — { files, contents }
 */
class ToolFileInput extends DevChefComponent {
  static get observedAttributes() {
    return ['accept', 'multiple', 'label'];
  }

  connectedCallback() {
    this.render();
    this._attachEventListeners();
  }

  disconnectedCallback() {}

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue !== newValue) this.render();
  }

  render() {
    const accept   = this.getAttribute('accept')   || '';
    const multiple = this.hasAttribute('multiple');
    const label    = this.getAttribute('label')    || 'Choose File';
    const uid      = `file-${Math.random().toString(36).slice(2, 9)}`;

    this.innerHTML = `
      <div class="tool-file-input">
        <input
          type="file"
          id="${uid}"
          accept="${escapeMarkup(accept)}"
          ${multiple ? 'multiple' : ''}
          style="display:none"
        />
        <button type="button" class="tool-btn secondary" data-trigger="${uid}">
          <span class="icon" aria-hidden="true">📂</span>
          ${escapeMarkup(label)}
        </button>
        <div class="file-drop-zone" aria-label="Drop files here">
          Drop files here or click the button
        </div>
        <div class="file-preview" aria-live="polite"></div>
      </div>
    `;
    this._attachEventListeners();
  }

  _attachEventListeners() {
    const input    = this.$('input[type="file"]');
    if (!input || input === this._boundFileInput) return;
    this._boundFileInput = input;
    const trigger  = this.$('button[data-trigger]');
    const dropZone = this.$('.file-drop-zone');

    trigger?.addEventListener('click', () => input?.click());
    input?.addEventListener('change', e => this._processFiles(Array.from(e.target.files)));

    if (dropZone) {
      dropZone.addEventListener('dragover',  e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
      dropZone.addEventListener('dragleave', e => { dropZone.classList.remove('drag-over'); });
      dropZone.addEventListener('drop',      e => {
        e.preventDefault();
        dropZone.classList.remove('drag-over');
        this._processFiles(Array.from(e.dataTransfer.files));
      });
    }
  }

  async _processFiles(files) {
    try {
      const contents = await Promise.all(
        files.map(f => this._readFile(f).then(content => ({ file: f, content })))
      );
      this._renderPreview(files);
      this.emit('file-loaded', { files, contents });
    } catch (error) {
      console.error('ToolFileInput: could not read file', error);
      this.emit('file-error', { error });
    }
  }

  _readFile(file) {
    return readFileAsText(file);
  }

  _renderPreview(files) {
    const preview = this.$('.file-preview');
    if (!preview) return;
    preview.innerHTML = files.map(f => `
      <div class="file-item">
        <span class="file-name">${escapeMarkup(f.name)}</span>
        <span class="file-size">${(f.size / 1024).toFixed(1)} KB</span>
      </div>
    `).join('');
  }
}

// =============================================================================
// 6. ToolStatus
// =============================================================================

/**
 * Status / notification bar with CSS-animated entry via @starting-style.
 *
 * Keeps DOM structure persistent across updates so CSS transitions fire
 * instead of replacing the element on each show() call.
 *
 * @element tool-status
 * @attr {string} message  - Status text (empty = hidden)
 * @attr {string} type     - success | error | warning | info
 * @attr {number} duration - Auto-hide after N ms (0 = stay)
 *
 * @method show(message, type?, duration?)
 * @method hide()
 *
 * @example
 * <tool-status id="status"></tool-status>
 * statusEl.show('Copied!', 'success', 2000);
 */
class ToolStatus extends DevChefComponent {
  static get observedAttributes() {
    return ['message', 'type', 'duration'];
  }

  constructor() {
    super();
    this._timer = null;
  }

  connectedCallback() {
    // Create persistent DOM structure once
    if (!this.$('.tool-status')) {
      this.innerHTML = `
        <div class="tool-status" role="status" aria-live="polite">
          <span class="status-icon" aria-hidden="true"></span>
          <span class="status-message"></span>
        </div>
      `;
    }
    this._sync();
  }

  disconnectedCallback() {
    this._clearTimer();
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue !== newValue) {
      this._sync();
      if (name === 'message' || name === 'duration') {
        this._scheduleHide();
      }
    }
  }

  _sync() {
    const bar     = this.$('.tool-status');
    const iconEl  = this.$('.status-icon');
    const msgEl   = this.$('.status-message');
    if (!bar || !iconEl || !msgEl) return;

    const message = this.getAttribute('message') || '';
    const type    = this.getAttribute('type')    || 'info';

    const icons = { success: '✓', error: '✗', warning: '⚠', info: 'ℹ' };

    // Update type class
    bar.className = `tool-status ${type}`;
    iconEl.textContent = icons[type] ?? icons.info;
    msgEl.textContent  = message;

    // Toggle visibility — @starting-style handles the entry animation
    if (message) {
      bar.classList.add('visible');
    } else {
      bar.classList.remove('visible');
    }
  }

  _scheduleHide() {
    this._clearTimer();
    const duration = parseInt(this.getAttribute('duration')) || 0;
    if (duration > 0) {
      this._timer = setTimeout(() => this.hide(), duration);
    }
  }

  _clearTimer() {
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
  }

  // Public API
  show(message, type = 'info', duration = 3000) {
    this.setAttribute('type',    type);
    this.setAttribute('message', message);
    if (duration) this.setAttribute('duration', String(duration));
  }

  hide() {
    this._clearTimer();
    this.setAttribute('message', '');
  }
}

// =============================================================================
// 7. ToolContainer
// =============================================================================

/**
 * Responsive layout container.
 *
 * @element tool-container
 * @attr {string} layout - single | split | grid
 * @slot header, main (default), footer
 */
class ToolContainer extends DevChefComponent {
  static get observedAttributes() {
    return ['layout'];
  }

  connectedCallback()                        { this.render(); }
  attributeChangedCallback(n, o, v)          { if (o !== v) this.render(); }

  render() {
    const layout = this.getAttribute('layout') || 'single';
    this.className = `tool-container layout-${layout}`;
    this.innerHTML = `
      <div class="tool-layout">
        <div class="tool-slot-header"><slot name="header"></slot></div>
        <div class="tool-slot-main"><slot name="main"></slot><slot></slot></div>
        <div class="tool-slot-footer"><slot name="footer"></slot></div>
      </div>
    `;
  }
}

// =============================================================================
// 8. ToolCheckbox
// =============================================================================

/**
 * Checkbox / switch. Keeps a real <input type="checkbox"> inside so forms,
 * keyboard and screen readers behave natively; `checked`, `value`, `disabled`
 * proxy to it, so legacy `el.checked` code keeps working on the host.
 *
 * @element tool-checkbox
 * @attr {string}  label    - Visible label (omit when an outer <label> supplies the text)
 * @attr {boolean} checked  - Initial state
 * @attr {boolean} disabled
 * @attr {boolean} switch   - Render as a toggle switch
 * @attr {string}  name, value
 * @fires change - detail: { checked, value }
 */
class ToolCheckbox extends DevChefComponent {
  static get observedAttributes() {
    return ['label', 'checked', 'disabled', 'switch', 'name', 'value'];
  }

  connectedCallback() {
    this.render();
    if (this._listening) return;
    this._listening = true;
    // Delegated on the host so it survives render(); the native events are
    // replaced by one component event whose target is the host.
    for (const type of ['change', 'input']) {
      this.addEventListener(type, e => {
        if (e.target === this || !(e.target instanceof HTMLInputElement)) return;
        e.stopImmediatePropagation();
        this.emit(type, { checked: e.target.checked, value: this.value });
      });
    }
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue || !this.isConnected) return;
    if (name === 'checked') {
      const input = this.$('input');
      if (input) input.checked = newValue !== null;
      return;
    }
    this.render();
  }

  render() {
    const existing = this.$('input');
    const checked = existing ? existing.checked : this.hasAttribute('checked');
    const label = this.getAttribute('label');
    const isSwitch = this.hasAttribute('switch');
    const input = `<input type="checkbox" class="tool-checkbox-input"
        ${isSwitch ? 'role="switch"' : ''}
        ${this.hasAttribute('disabled') ? 'disabled' : ''}
        ${this.getAttribute('name') ? `name="${escapeMarkup(this.getAttribute('name'))}"` : ''}
        ${this.getAttribute('value') != null ? `value="${escapeMarkup(this.getAttribute('value'))}"` : ''}>`;
    const box = '<span class="tool-checkbox-box" aria-hidden="true"></span>';

    this.classList.toggle('tool-checkbox-switch', isSwitch);
    this.innerHTML = label != null
      ? `<label class="tool-checkbox">${input}${box}<span class="tool-checkbox-label">${escapeMarkup(label)}</span></label>`
      : `<span class="tool-checkbox">${input}${box}</span>`;
    this.$('input').checked = checked;
  }

  /** Lets generic helpers (`el.type === 'checkbox'`) treat the host like the native input. */
  get type() { return 'checkbox'; }

  get checked() { return this.$('input')?.checked ?? this.hasAttribute('checked'); }
  set checked(value) {
    const input = this.$('input');
    if (input) input.checked = Boolean(value);
  }

  get indeterminate() { return this.$('input')?.indeterminate ?? false; }
  set indeterminate(value) {
    const input = this.$('input');
    if (input) input.indeterminate = Boolean(value);
  }

  get value() { return this.getAttribute('value') ?? 'on'; }
  set value(value) { this.setAttribute('value', value); }

  get disabled() { return this.hasAttribute('disabled'); }
  set disabled(value) { reflectBooleanAttribute(this, 'disabled', value); }

  get name() { return this.getAttribute('name') || ''; }
  set name(value) { this.setAttribute('name', value); }

  toggle() {
    const input = this.$('input');
    if (input && !input.disabled) input.click();
  }
  click() { this.toggle(); }
  focus() { this.$('input')?.focus(); }
}

// =============================================================================
// 9. ToolRadioGroup
// =============================================================================

/**
 * Group of mutually exclusive options.
 *
 * @element tool-radio-group
 * @attr {string} name      - Group name (defaults to a generated one)
 * @attr {string} options   - JSON: [{value, label}, ...]
 * @attr {string} value     - Selected value
 * @attr {string} orientation - horizontal (default) | vertical
 * @fires change - detail: { value }
 */
class ToolRadioGroup extends DevChefComponent {
  static get observedAttributes() {
    return ['options', 'value', 'name', 'orientation', 'disabled'];
  }

  connectedCallback() {
    this.render();
    if (this._listening) return;
    this._listening = true;
    this.addEventListener('change', e => {
      if (e.target === this || !(e.target instanceof HTMLInputElement)) return;
      e.stopImmediatePropagation();
      this.setAttribute('value', e.target.value);
      this.emit('change', { value: e.target.value });
    });
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue || !this.isConnected) return;
    if (name === 'value') {
      this.$$('input').forEach(input => { input.checked = input.value === newValue; });
      return;
    }
    this.render();
  }

  get _options() {
    try {
      return JSON.parse(this.getAttribute('options') || '[]');
    } catch (error) {
      console.error('ToolRadioGroup: invalid options JSON', error);
      return [];
    }
  }

  render() {
    this._name = this.getAttribute('name') || this._name || `radio-${Math.random().toString(36).slice(2, 8)}`;
    const value = this.getAttribute('value') ?? '';
    const disabled = this.hasAttribute('disabled');
    const orientation = this.getAttribute('orientation') === 'vertical' ? 'vertical' : 'horizontal';

    this.setAttribute('role', 'radiogroup');
    this.innerHTML = `<div class="tool-radio-group ${orientation}">${this._options.map(option => `
      <label class="tool-radio">
        <input type="radio" name="${escapeMarkup(this._name)}" value="${escapeMarkup(option.value)}"
          ${option.value === value ? 'checked' : ''} ${disabled || option.disabled ? 'disabled' : ''}>
        <span class="tool-radio-dot" aria-hidden="true"></span>
        <span class="tool-radio-label">${escapeMarkup(option.label ?? option.value)}</span>
      </label>`).join('')}</div>`;
  }

  get value() { return this.$('input:checked')?.value ?? this.getAttribute('value') ?? ''; }
  set value(next) {
    const value = next == null ? '' : String(next);
    if (value === this.value) return;
    this.setAttribute('value', value);
    this.emit('change', { value });
  }

  setOptions(options) { this.setAttribute('options', JSON.stringify(options)); }
  getValue() { return this.value; }
  setValue(value) { this.value = value; }
  focus() { (this.$('input:checked') || this.$('input'))?.focus(); }
}

// =============================================================================
// 10. ToolTabs
// =============================================================================

/**
 * Tab strip with roving keyboard focus. Optionally drives panels:
 * `panels="#tab-{value}"` shows the matching panel (hidden + `.active`), so
 * existing `.tab-content.active` CSS keeps working.
 *
 * @element tool-tabs
 * @attr {string} options - JSON: [{value, label, icon?}, ...]
 * @attr {string} value   - Selected tab
 * @attr {string} panels  - Selector template for panels, `{value}` is replaced
 * @attr {string} variant - tabs (default) | segmented
 * @fires change - detail: { value }
 */
class ToolTabs extends DevChefComponent {
  static get observedAttributes() {
    return ['options', 'value', 'panels', 'variant'];
  }

  connectedCallback() {
    this.render();
    // Panels may be parsed after this element; re-sync once the tree settles.
    queueMicrotask(() => { if (this.isConnected) this._syncPanels(); });
    if (this._listening) return;
    this._listening = true;
    this.addEventListener('click', e => {
      const tab = e.target instanceof Element ? e.target.closest('[role="tab"]') : null;
      if (tab && this.contains(tab) && !tab.disabled) this.select(tab.dataset.value);
    });
    this.addEventListener('keydown', e => this._onKeydown(e));
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue || !this.isConnected) return;
    if (name === 'value') {
      this._syncSelection();
    } else {
      this.render();
    }
  }

  get _options() {
    try {
      return JSON.parse(this.getAttribute('options') || '[]');
    } catch (error) {
      console.error('ToolTabs: invalid options JSON', error);
      return [];
    }
  }

  render() {
    const options = this._options;
    let value = this.getAttribute('value');
    if (value == null || !options.some(o => o.value === value)) value = options[0]?.value ?? '';
    const variant = this.getAttribute('variant') === 'segmented' ? 'segmented' : 'tabs';

    this.innerHTML = `<div class="tool-tabs ${variant}" role="tablist">${options.map(option => `
      <button type="button" role="tab" class="tool-tab" data-value="${escapeMarkup(option.value)}"
        ${option.disabled ? 'disabled' : ''}>
        ${option.icon ? `<span class="icon" aria-hidden="true">${escapeMarkup(option.icon)}</span>` : ''}
        <span class="label">${escapeMarkup(option.label ?? option.value)}</span>
      </button>`).join('')}</div>`;
    this._value = value;
    this._syncSelection();
  }

  _syncSelection() {
    const value = this.getAttribute('value') ?? this._value;
    this._value = value;
    this.$$('[role="tab"]').forEach(tab => {
      const selected = tab.dataset.value === value;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      tab.classList.toggle('active', selected);
    });
    this._syncPanels();
  }

  _panelFor(value) {
    const template = this.getAttribute('panels');
    if (!template) return null;
    const selector = template.replace('{value}', typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(value) : value);
    for (let node = this.parentElement; node; node = node.parentElement) {
      const found = node.querySelector(selector);
      if (found) return found;
    }
    return null;
  }

  _syncPanels() {
    if (!this.hasAttribute('panels')) return;
    for (const option of this._options) {
      const panel = this._panelFor(option.value);
      if (!panel) continue;
      const active = option.value === this._value;
      panel.hidden = !active;
      panel.classList.toggle('active', active);
    }
  }

  _onKeydown(e) {
    const tabs = Array.from(this.$$('[role="tab"]:not([disabled])'));
    const index = tabs.indexOf(document.activeElement);
    if (index < 0) return;
    const next = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[e.key];
    if (next == null) return;
    e.preventDefault();
    tabs[next].focus();
    this.select(tabs[next].dataset.value);
  }

  select(value) {
    const next = value == null ? '' : String(value);
    if (next === this._value) return;
    this.setAttribute('value', next);
    this.emit('change', { value: next });
  }

  setOptions(options) { this.setAttribute('options', JSON.stringify(options)); }
  getValue() { return this.value; }
  setValue(value) { this.value = value; }

  get value() { return this._value ?? this.getAttribute('value') ?? ''; }
  set value(next) { this.select(next); }
}

// =============================================================================
// 11. ToolChips
// =============================================================================

/**
 * Selectable chips (presets, filters). Single select by default; clicking the
 * active chip clears it unless `required`. With `multiple`, `value` is an array.
 *
 * @element tool-chips
 * @attr {string}  options  - JSON: [{value, label}, ...]
 * @attr {string}  value    - Selected value (single) / JSON array (multiple)
 * @attr {boolean} multiple
 * @attr {boolean} required - Single mode: the active chip cannot be deselected
 * @fires change - detail: { value }
 */
class ToolChips extends DevChefComponent {
  static get observedAttributes() {
    return ['options', 'value', 'multiple', 'required'];
  }

  connectedCallback() {
    this.render();
    if (this._listening) return;
    this._listening = true;
    this.addEventListener('click', e => {
      const chip = e.target instanceof Element ? e.target.closest('.tool-chip') : null;
      if (chip && this.contains(chip) && !chip.disabled) this._toggle(chip.dataset.value);
    });
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue || !this.isConnected) return;
    if (name === 'value') this._syncSelection();
    else this.render();
  }

  get _options() {
    try {
      return JSON.parse(this.getAttribute('options') || '[]');
    } catch (error) {
      console.error('ToolChips: invalid options JSON', error);
      return [];
    }
  }

  get multiple() { return this.hasAttribute('multiple'); }

  _selection() {
    const raw = this.getAttribute('value');
    if (this.multiple) {
      try {
        const parsed = JSON.parse(raw || '[]');
        return Array.isArray(parsed) ? parsed.map(String) : [];
      } catch {
        return [];
      }
    }
    return raw ? [raw] : [];
  }

  render() {
    this.innerHTML = `<div class="tool-chips" role="group">${this._options.map(option => `
      <button type="button" class="tool-chip" data-value="${escapeMarkup(option.value)}" aria-pressed="false"
        ${option.disabled ? 'disabled' : ''}>${escapeMarkup(option.label ?? option.value)}</button>`).join('')}</div>`;
    this._syncSelection();
  }

  _syncSelection() {
    const selected = new Set(this._selection());
    this.$$('.tool-chip').forEach(chip => {
      const on = selected.has(chip.dataset.value);
      chip.setAttribute('aria-pressed', String(on));
      chip.classList.toggle('active', on);
    });
  }

  _toggle(value) {
    const current = this._selection();
    let next;
    if (this.multiple) {
      next = current.includes(value) ? current.filter(v => v !== value) : [...current, value];
      this.setAttribute('value', JSON.stringify(next));
      this.emit('change', { value: next });
      return;
    }
    const clearing = current[0] === value;
    if (clearing && this.hasAttribute('required')) return;
    next = clearing ? '' : value;
    this.setAttribute('value', next);
    this.emit('change', { value: next || null });
  }

  setOptions(options) { this.setAttribute('options', JSON.stringify(options)); }
  getValue() { return this.value; }
  setValue(value) { this.value = value; }

  get value() {
    return this.multiple ? this._selection() : (this._selection()[0] ?? null);
  }
  set value(next) {
    if (this.multiple) this.setAttribute('value', JSON.stringify([].concat(next ?? []).map(String)));
    else this.setAttribute('value', next == null ? '' : String(next));
  }
}

// =============================================================================
// 12. ToolDialog
// =============================================================================

/**
 * Modal dialog on the native <dialog> element: top layer, ::backdrop, focus
 * trap and Esc handling come from the browser.
 *
 * @element tool-dialog
 * @attr {string}  heading
 * @attr {boolean} dismissable - Close on backdrop click (default true; `dismissable="false"` to disable)
 * @method open(), close(returnValue)
 * @fires dialog-close - detail: { returnValue }
 *
 * Elements inside with [data-dialog-close] close it, passing their
 * `data-dialog-close` value as the return value.
 */
class ToolDialog extends DevChefComponent {
  static get observedAttributes() {
    return ['heading'];
  }

  connectedCallback() {
    if (this._dialog) return;
    const children = Array.from(this.childNodes);
    const heading = this.getAttribute('heading') || '';
    const dialog = document.createElement('dialog');
    dialog.className = 'tool-dialog';
    dialog.innerHTML = `
      <div class="tool-dialog-header">
        <h3 class="tool-dialog-title">${escapeMarkup(heading)}</h3>
        <button type="button" class="tool-dialog-x" data-dialog-close="" aria-label="Close">×</button>
      </div>
      <div class="tool-dialog-body"></div>`;
    const body = dialog.querySelector('.tool-dialog-body');
    children.forEach(node => body.appendChild(node));
    this.appendChild(dialog);
    this._dialog = dialog;

    dialog.addEventListener('click', e => {
      if (e.target === dialog && this.getAttribute('dismissable') !== 'false') {
        // A click on the ::backdrop targets the <dialog> itself.
        this.close('dismiss');
        return;
      }
      const closer = e.target instanceof Element ? e.target.closest('[data-dialog-close]') : null;
      if (closer && dialog.contains(closer)) this.close(closer.getAttribute('data-dialog-close') || 'close');
    });
    dialog.addEventListener('close', () => {
      this.emit('dialog-close', { returnValue: dialog.returnValue });
    });
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (name === 'heading' && this._dialog) {
      this._dialog.querySelector('.tool-dialog-title').textContent = newValue || '';
    }
  }

  get body() { return this._dialog?.querySelector('.tool-dialog-body') ?? null; }
  get isOpen() { return Boolean(this._dialog?.open); }

  open() {
    if (!this._dialog || this._dialog.open) return;
    if (typeof this._dialog.showModal === 'function') this._dialog.showModal();
    else this._dialog.setAttribute('open', '');
  }

  close(returnValue = '') {
    if (!this._dialog?.open) return;
    if (typeof this._dialog.close === 'function') this._dialog.close(returnValue);
    else this._dialog.removeAttribute('open');
  }
}

// =============================================================================
// Register
// =============================================================================

export function registerComponents() {
  if (customElements.get('tool-button')) return;

  customElements.define('tool-button',     ToolButton);
  customElements.define('tool-textarea',   ToolTextarea);
  customElements.define('tool-input',      ToolInput);
  customElements.define('tool-select',     ToolSelect);
  customElements.define('tool-file-input', ToolFileInput);
  customElements.define('tool-status',     ToolStatus);
  customElements.define('tool-container',  ToolContainer);
  customElements.define('tool-checkbox',    ToolCheckbox);
  customElements.define('tool-radio-group', ToolRadioGroup);
  customElements.define('tool-tabs',        ToolTabs);
  customElements.define('tool-chips',       ToolChips);
  customElements.define('tool-dialog',      ToolDialog);
}

if (typeof window !== 'undefined') {
  registerComponents();
}

export {
  DevChefComponent,
  ToolButton,
  ToolTextarea,
  ToolInput,
  ToolSelect,
  ToolFileInput,
  ToolStatus,
  ToolContainer,
  ToolCheckbox,
  ToolRadioGroup,
  ToolTabs,
  ToolChips,
  ToolDialog
};
