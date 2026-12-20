// Progressive enhancement only. Every page must be fully usable with this
// file absent - navigation, forms, sorting, filtering, pagination, and CRUD
// all work via plain links and form posts. This script only adds
// conveniences (bulk row selection, scroll position preservation,
// configured-page auto-refresh, and a home page filter box) on top of that.
(function () {
  document.documentElement.classList.remove('no-js');
  document.documentElement.classList.add('js');

  // Bulk row selection: a "select all" checkbox toggles every row checkbox
  // in the same table. Without this script, rows are still selectable one
  // by one - this is a convenience, not a requirement for the feature to work.
  document.querySelectorAll('[data-select-all-rows]').forEach((selectAll) => {
    const form = selectAll.closest('form');
    if (!form) return;
    const rowCheckboxes = () => form.querySelectorAll('input[type="checkbox"][name="rowKey"]');
    selectAll.addEventListener('change', () => {
      rowCheckboxes().forEach((cb) => {
        cb.checked = selectAll.checked;
      });
    });
    form.addEventListener('change', (e) => {
      if (e.target === selectAll || e.target.name !== 'rowKey') return;
      const boxes = [...rowCheckboxes()];
      selectAll.checked = boxes.length > 0 && boxes.every((cb) => cb.checked);
    });
  });

  // Generated SQL/INSERT output: select the full contents on focus, so a
  // click + Ctrl/Cmd-A + Ctrl/Cmd-C copies everything in one go. Without
  // this the text is still fully readable and selectable manually.
  document.querySelectorAll('[data-select-on-focus]').forEach((el) => {
    el.addEventListener('focus', () => el.select());
  });

  // Scroll position preservation: sort/filter/search/pagination links are
  // full page loads to the same path with a different query string, and the
  // browser has no notion that they're "the same list, just moved around" -
  // it always scrolls back to the top. This remembers the last scroll offset
  // per path (not per full URL, since the query string is exactly what
  // changes on every one of those navigations) and restores it after load.
  // Without this script the page still works, it just always lands at the top.
  try {
    const scrollKey = 'mosaic:scroll:' + location.pathname;
    const saved = sessionStorage.getItem(scrollKey);
    if (saved !== null) window.scrollTo(0, Number(saved));

    let ticking = false;
    window.addEventListener(
      'scroll',
      () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => {
          sessionStorage.setItem(scrollKey, String(window.scrollY));
          ticking = false;
        });
      },
      { passive: true },
    );
  } catch {
    // sessionStorage unavailable (private browsing, disabled storage) - the
    // page just behaves like it always did.
  }

  // Home page filter box: narrows the Databases/Files lists to sources whose
  // list item text matches, as you type. Without this script the box is
  // still visible but inert - every source stays listed, which is exactly
  // today's behavior, so nothing is lost by JS being absent.
  document.querySelectorAll('[data-home-filter]').forEach((input) => {
    const groups = [...document.querySelectorAll('[data-filter-group]')];
    const emptyMessage = document.querySelector('[data-filter-empty]');
    const emptyTerm = document.querySelector('[data-filter-empty-term]');
    input.addEventListener('input', () => {
      const term = input.value.trim().toLowerCase();
      let totalItems = 0;
      let totalVisible = 0;
      groups.forEach((group) => {
        const items = [...group.querySelectorAll('li')];
        let visibleInGroup = 0;
        items.forEach((li) => {
          const match = !term || li.textContent.toLowerCase().includes(term);
          li.hidden = !match;
          if (match) visibleInGroup += 1;
        });
        group.hidden = items.length > 0 && visibleInGroup === 0;
        totalItems += items.length;
        totalVisible += visibleInGroup;
      });
      if (emptyMessage) emptyMessage.hidden = !(term && totalItems > 0 && totalVisible === 0);
      if (emptyTerm) emptyTerm.textContent = term;
    });
  });

  // Auto-refresh for configured pages that declare a block-level
  // `refresh.intervalSeconds`. Mosaic has no per-block partial reload, so
  // this reloads the whole page - a safe superset of refreshing just the
  // block(s) that asked for it. Paused while an input/textarea/select has
  // focus so a live dashboard doesn't yank a filter or a write-action form
  // out from under someone mid-edit; without this script the page simply
  // never auto-refreshes, which is still a fully working page.
  document.querySelectorAll('[data-refresh-seconds]').forEach((el) => {
    const seconds = Number(el.dataset.refreshSeconds);
    if (!(seconds > 0)) return;
    let timer = null;
    let paused = false;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      if (paused) return;
      timer = setTimeout(() => window.location.reload(), seconds * 1000);
    };
    document.addEventListener('focusin', (e) => {
      if (e.target.matches?.('input, textarea, select')) {
        paused = true;
        if (timer) clearTimeout(timer);
      }
    });
    document.addEventListener('focusout', (e) => {
      if (e.target.matches?.('input, textarea, select')) {
        paused = false;
        schedule();
      }
    });
    schedule();
  });
})();
