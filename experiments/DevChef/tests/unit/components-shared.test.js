import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Window } from 'happy-dom';

let testWindow;

function setWritableGlobal(name, value) {
  Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}

beforeEach(async () => {
  testWindow = new Window({ url: 'http://localhost/' });
  setWritableGlobal('window', testWindow);
  setWritableGlobal('document', testWindow.document);
  setWritableGlobal('navigator', testWindow.navigator);
  setWritableGlobal('CustomEvent', testWindow.CustomEvent);
  setWritableGlobal('Event', testWindow.Event);
  setWritableGlobal('Element', testWindow.Element);
  setWritableGlobal('HTMLElement', testWindow.HTMLElement);
  setWritableGlobal('HTMLInputElement', testWindow.HTMLInputElement);
  setWritableGlobal('HTMLSelectElement', testWindow.HTMLSelectElement);
  setWritableGlobal('HTMLTemplateElement', testWindow.HTMLTemplateElement);
  setWritableGlobal('MutationObserver', testWindow.MutationObserver);
  setWritableGlobal('customElements', testWindow.customElements);
  setWritableGlobal('CSS', { supports: () => false });
  document.body.innerHTML = '';
  vi.resetModules();
  await import('../../core/components.js');
});

afterEach(() => {
  document.body.innerHTML = '';
  testWindow?.close();
});

describe('tool-checkbox', () => {
  it('proxies checked and re-emits a single change event from the host', () => {
    const box = document.createElement('tool-checkbox');
    box.id = 'c1';
    document.body.appendChild(box);
    const seen = [];
    box.addEventListener('change', e => seen.push(e.target.tagName.toLowerCase()));
    expect(box.checked).toBe(false);
    box.checked = true;
    expect(box.querySelector('input').checked).toBe(true);
    box.querySelector('input').dispatchEvent(new Event('change', { bubbles: true }));
    expect(seen).toEqual(['tool-checkbox']);
  });

  it('is produced by upgradeLegacyControls and keeps id/checked', async () => {
    const { upgradeLegacyControls } = await import('../../core/components.js');
    document.body.innerHTML = '<label><input type="checkbox" id="x" checked> Opt</label>';
    upgradeLegacyControls(document.body);
    const el = document.getElementById('x');
    expect(el.tagName.toLowerCase()).toBe('tool-checkbox');
    expect(el.checked).toBe(true);
  });
});

describe('tool-radio-group', () => {
  it('selects by value and emits change', () => {
    const g = document.createElement('tool-radio-group');
    g.setAttribute('options', JSON.stringify([{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]));
    g.setAttribute('value', 'a');
    document.body.appendChild(g);
    expect(g.value).toBe('a');
    let got = null;
    g.addEventListener('change', e => { got = e.detail.value; });
    const b = g.querySelector('input[value="b"]');
    b.checked = true;
    b.dispatchEvent(new Event('change', { bubbles: true }));
    expect(got).toBe('b');
    expect(g.value).toBe('b');
  });
});

describe('tool-tabs', () => {
  it('switches panels and selection', async () => {
    document.body.innerHTML = '<div><tool-tabs panels="#p-{value}" value="one" options=\'[{"value":"one","label":"One"},{"value":"two","label":"Two"}]\'></tool-tabs><div id="p-one"></div><div id="p-two"></div></div>';
    const tabs = document.querySelector('tool-tabs');
    await Promise.resolve();
    expect(document.getElementById('p-two').hidden).toBe(true);
    tabs.querySelector('[data-value="two"]').click();
    expect(tabs.value).toBe('two');
    expect(document.getElementById('p-one').hidden).toBe(true);
    expect(document.getElementById('p-two').hidden).toBe(false);
    tabs.querySelector('[data-value="two"]').focus();
    tabs.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(tabs.value).toBe('one');
  });
});

describe('tool-chips', () => {
  it('toggles single selection and clears on second click', () => {
    const c = document.createElement('tool-chips');
    c.setAttribute('options', JSON.stringify([{ value: 'x', label: 'X' }]));
    document.body.appendChild(c);
    const vals = [];
    c.addEventListener('change', e => vals.push(e.detail.value));
    c.querySelector('.tool-chip').click();
    c.querySelector('.tool-chip').click();
    expect(vals).toEqual(['x', null]);
  });
});
