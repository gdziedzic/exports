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

describe('tool-button', () => {
  it('keeps firing tool-click after loading/label changes re-render it', () => {
    const button = document.createElement('tool-button');
    button.setAttribute('label', 'Go');
    document.body.appendChild(button);

    let clicks = 0;
    button.addEventListener('tool-click', () => { clicks += 1; });

    button.querySelector('button').click();
    button.setLoading(true);
    button.setLoading(false);
    button.setLabel('Run');
    button.querySelector('button').click();

    expect(clicks).toBe(2);
  });

  it('escapes its label instead of rendering it as HTML', () => {
    const button = document.createElement('tool-button');
    button.setAttribute('label', '<img src=x onerror=alert(1)>');
    document.body.appendChild(button);

    expect(button.querySelector('img')).toBeNull();
    expect(button.querySelector('.label').textContent).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('tool-textarea / tool-input', () => {
  it('does not wipe typed text when a presentation attribute changes', () => {
    const textarea = document.createElement('tool-textarea');
    document.body.appendChild(textarea);
    textarea.value = 'hello <b>world</b> &amp;';
    textarea.setAttribute('placeholder', 'new placeholder');
    expect(textarea.value).toBe('hello <b>world</b> &amp;');

    const input = document.createElement('tool-input');
    document.body.appendChild(input);
    input.value = 'abc';
    input.setAttribute('placeholder', 'x');
    expect(input.value).toBe('abc');
  });
});

describe('tool-select', () => {
  function makeSelect() {
    const select = document.createElement('tool-select');
    select.setAttribute('options', JSON.stringify([
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' }
    ]));
    select.setAttribute('value', 'a');
    document.body.appendChild(select);
    return select;
  }

  it('does not recurse when a change handler writes the same value back', () => {
    const select = makeSelect();
    let calls = 0;
    select.addEventListener('change', (event) => {
      calls += 1;
      select.value = event.detail.value;
    });

    expect(() => { select.value = 'b'; }).not.toThrow();
    expect(calls).toBe(1);
    expect(select.value).toBe('b');
  });

  it('does not emit when the value is unchanged', () => {
    const select = makeSelect();
    let calls = 0;
    select.addEventListener('change', () => { calls += 1; });
    select.value = 'a';
    expect(calls).toBe(0);
  });

  it('keeps emitting after repeated user changes', () => {
    const select = makeSelect();
    const seen = [];
    select.addEventListener('change', (event) => seen.push(event.detail?.value));

    for (const value of ['b', 'a', 'b']) {
      const inner = select.querySelector('select');
      inner.value = value;
      inner.dispatchEvent(new Event('change', { bubbles: true }));
    }

    expect(seen).toEqual(['b', 'a', 'b']);
  });
});
