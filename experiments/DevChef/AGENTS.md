# DevChef Repository Guidelines

## Shared Tool UI Status
- Shared UI infrastructure already exists, but adoption is mixed across older tools. Treat new work as an opportunity to consolidate toward the shared patterns instead of adding another bespoke control style.
- `core/components.js` provides the current Web Components: `tool-button`, `tool-textarea`, `tool-input`, `tool-select`, `tool-file-input`, `tool-status`, and `tool-container`.
- `tools/shared-styles.css` provides the common tool layout, theme variables, form styling, status styles, and shell helper classes such as `tool-shell`, `tool-shell-grid`, `tool-shell-action-row`, `tool-shell-settings`, and `tool-shell-validation`.
- `core/tool-utils.js` provides shared behavior for common tool actions including clipboard copy, status/error display, file download, debouncing/throttling, persisted tool state, validation helpers, escaping, and sorting.
- `core/tool-shell.js` is an optional higher-level helper for simple input/output/action tools. It can generate a standard shell template and wire common actions such as process, copy, clear, reset, import, export, examples, validation, and persisted settings.
- `core/tool-presets.js` normalizes tool examples and presets. Use catalog-only strings for search/docs examples, and rich objects with `input`, `output`, `settings`, or `controls` for runnable presets.
- `tools/_template.html`, `tools/component-demo.html`, and `docs/components.md` are the best references before creating or refactoring a tool UI.

## Shared Controls
- Use DevChef's shared Web Components from `core/components.js` for new tool and app-facing controls whenever a matching component exists.
- Prefer `tool-button`, `tool-input`, `tool-textarea`, `tool-select`, `tool-checkbox` (add `switch` for a toggle), `tool-radio-group`, `tool-tabs`, `tool-chips`, `tool-dialog`, `tool-file-input`, `tool-status`, and `tool-container` over raw form controls in new DevChef UI.
- Tools must not ship raw radios, hand-rolled tab/pill buttons, custom modals, or native `alert`/`confirm`/`prompt` (use `core/notifications.js`). `tests/unit/shared-controls-lint.test.js` enforces this. Sanctioned native leftovers: hidden `<input type="file">` behind a button, and `<input type="color">`.
- Static `<input type="checkbox">` and text-like/date inputs in a tool template are auto-upgraded by `upgradeLegacyControls`; markup built in JS strings must emit the shared tags directly.

## Tool UX Contract
- Every tool gets, via `core/tool-ux.js` (wired in `openTool`): autofocus of the main input, and Ctrl+Enter = primary action. Nothing to implement per tool.
- Fine-tune or opt into live results with an optional manifest block: `"ux": { "primary": "#input", "run": "#go-btn", "live": true, "liveDelay": 400 }`. Use `live` only for idempotent parse/convert actions; random generators should not be live.
- New tools should work as "open, paste, result": prefer live results over a required button, keep advanced options collapsed or secondary, and ship at least one runnable example.

- Progressive disclosure: list rarely-needed blocks in `"ux": { "collapse": [{ "selector": ".x", "label": "More options" }] }` (`group: true` wraps all matches in one disclosure). The nodes are moved into a native `<details>`, so ids and listeners survive; state is remembered per tool. Never collapse the input, the primary action, the output or anything most runs need.

## Sidebar
- Layout: the last block of `app.css` ("LAYOUT LAYER") owns shell spacing, the page margin token `--page-pad`, the narrow-screen sidebar drawer (`body.sidebar-narrow`, <=900px, driven by `core/sidebar-ux.js`) and the rules that keep tool UIs from overflowing. `tool-button`/`tool-select`/`tool-input`/`tool-textarea` hosts are layout-only (no border/background/padding): style the inner control, never the host. Tools must not set `body` padding; `tests/e2e/responsive.spec.js` fails any tool that scrolls sideways at 390/768/1280px.
- `core/formats.js` (JSON/YAML/XML/TOML parse+stringify, `convert`, `queryPath` JSONPath subset) and `core/table-parse.js` (table detection, `parseTable`, `exportTable`) are pure, DOM-free modules with unit tests; the Format Converter and Table Parser tools are thin UIs over them. YAML is a block subset (no anchors/tags/multi-doc) and fails with a clear error.
- `core/sidebar-ux.js` owns width (drag, arrow keys, double-click reset; 200-520px, persisted), hide/show (`Ctrl+\`, edge arrow; focus mode also hides it) and the What/Why/How hint cards.
- Every pinned sidebar control needs a `PINNED_HINTS` entry (selector, title, what, why, how, shortcut). `tests/e2e/sidebar-ux.spec.js` fails for a header button without one. Do not add native `title` or `data-tooltip` to those controls.
- Do not set `#sidebar` width in CSS; use the `--sidebar-w` variable. Tool names must wrap, never ellipsize (the e2e suite checks this).

## Shared Code
- Common behavior lives in `core/tool-utils.js`: `copyToClipboard`, `downloadAsFile`/`downloadBlob`, `readFileAsText`, `escapeHtml`, `loadJSON`/`saveJSON`, `delegate`, `renderChips`, `debounce`, and the status helpers. Import it (`../core/tool-utils.js`) instead of re-implementing; the lint test fails on local `escapeHtml`, `FileReader` and `URL.createObjectURL` copies in tools.
- `core/tool-utils.js` must stay import-free so core modules can depend on it without cycles.
- Listen to component events such as `tool-click` and use component methods such as `setLoading`, `setDisabled`, `getValue`, `setValue`, `show`, and `hide` instead of reaching into component internals.
- For simple text-in/text-out tools, consider `createToolShellTemplate()` and `createToolShell()` from `core/tool-shell.js` before hand-wiring repeated copy/clear/export/status behavior.
- When adding examples, prefer runnable presets for common workflows: sample JSON, SQL, JWTs, regexes, KQL queries, connection strings, and expected output where useful.
- Keep tool-specific CSS focused on layout and state presentation. Reuse `tools/shared-styles.css`, existing `app.css` variables, and the shared component variants before adding bespoke control styles.
- When touching an older tool that uses raw controls or duplicate helpers, migrate only the controls needed for the change unless the user explicitly asks for a broader refactor.
- The Tool Health Dashboard in `core/tool-health.js` is app-facing diagnostics UI and should continue to use common/shared controls for actions and filters.

## Tool Metadata
- `tools/index.json` is currently the canonical discovery registry and supports rich metadata objects; legacy filename strings still load for backwards compatibility.
- Each tool's embedded `script[type="devchef-manifest"]` is the source of truth for `id`, `name`, `category`, `description`, `version`, and `keywords`.
- Keep the filename in `tools/index.json` and the embedded manifest in sync when adding, renaming, or removing a tool.
- Rich registry entries, generated tool docs, and metadata fields such as aliases, examples, maturity, last updated, or test coverage are wired into search, diagnostics, and `npm run generate:tools-readme`.

## Loading and Design Layer (v12)
- Tools load lazily: the loader registers each tool from its `tools/index.json` entry and fetches its HTML/module on first open (hover prefetch, idle warm-up for recent tools). `openTool()` returns a Promise; `await` it in tests.
- Index entries must carry `description`, `version`, `keywords`, `ux` for this to work. After editing any tool manifest run `npm run sync:index` (`npm run check:index` fails when stale; a unit test enforces it).
- `core/v12.css` loads last and owns the design tokens (accent, radii, control height, motion) and shell/control polish. Add new token or shell styling there; keep per-tool CSS layout-only. Every new core asset must also be listed in `sw.js` `STATIC_FILES`.

## Keyboard Shortcuts
- Register every global shortcut through `shortcuts.register()` in `core/shortcuts.js`; never add a `keydown` listener that matches `ctrlKey`/`metaKey` plus `e.key` by hand (a unit test fails on it).
- `register()` refuses combos already in use and combos browsers reserve (Ctrl+N/T/W, Ctrl+Shift+N/T/W/Q), and the e2e suite fails if any registration was rejected.
- Avoid `Alt` combos (AltGr on Polish and other layouts), and match digits and punctuation by physical key, which the registry already does.
- The `?` help dialog is generated from the registry; update `README.md` / `KEYBOARD_NAVIGATION.md` when a combo changes.

## Local Validation
- `npm run check:syntax` parses core, app, the service worker and every tool's inline scripts; CI runs it before the unit tests.
- For UI changes, run `npm run test:unit` when dependencies are installed.
- For dashboard or navigation changes, smoke test through a local static server and verify the view opens in the browser.
