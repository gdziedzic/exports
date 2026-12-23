# DevChef Dependencies

_Audited 2026-12-21, version 12.0.0._

## Shipped app: no third-party dependencies

DevChef loads nothing from a CDN and bundles no libraries. Verified by scanning `index.html`, `app.js`,
`sw.js`, `app.css`, `core/` and `tools/`:

- no `<script src>` / `<link href>` to another origin, no `@import url()`, no remote ES-module imports;
- no web fonts (system font stacks only), no analytics, no telemetry;
- no vendored or minified library files; the largest non-HTML asset is the in-house `tools/fix-parser.js`;
- the only outbound `fetch()` calls are same-origin (`tools/`, `sw.js`) or user-initiated: `core/plugins.js`
  `loadFromURL` (loads a plugin the user points at), `core/databridge.js` `connectToAPI` (user-supplied base URL).
- URLs such as `cdn.jsdelivr.net`, `api.github.com` or `portal.azure.com` in `tools/extractor-v5.html` are sample
  input text for the extractor, not requests.

### Browser platform APIs relied on

Service Worker + Cache API (secure context: `https:` or `localhost`), `crypto.subtle` (hash/JWT tools; secure
context), Clipboard API, Blob / `URL.createObjectURL`, `DOMParser`, `localStorage`, Web Components (custom
elements), `matchMedia`, `Intl`, `MutationObserver`, `IntersectionObserver`, `PerformanceObserver`.
`new Function()` / `eval()` are used on purpose by the expression tools and the plugin loader.

## Development dependencies (npm, `devDependencies` only)

| Package | Pinned | Latest | Used for | License |
|---|---|---|---|---|
| `@playwright/test` | 1.57.0 | 1.66.1 | e2e tests | Apache-2.0 |
| `vitest` | 2.1.9 | 5.1.2 | unit tests | MIT |
| `happy-dom` | 20.9.0 | 21.0.4 | DOM for component tests | MIT |

102 packages in the lockfile, all dev-only (50 are platform-specific optional binaries such as esbuild/rollup
builds); licenses are MIT (47), Apache-2.0 (4), ISC (2), BSD (2) for the installed set. Nothing here reaches users.

`npm audit`: 2 moderate advisories, both inside vitest 2.x's dev server (`@vitest/mocker`, `esbuild`/`vite`).
They only matter while `vitest` runs in watch/UI mode on a developer machine. The fix is vitest 5, a breaking
upgrade that needs its own change.

## Tooling outside npm

| Tool | Where | Notes |
|---|---|---|
| Node.js 20 | CI, `scripts/*.mjs` | scripts use only Node built-ins |
| Python 3 `http.server` | Playwright `webServer`, local dev | any static server works |
| Chromium | Playwright | installed by `npx playwright install` |
| GitHub Actions `actions/checkout@v4`, `setup-node@v4`, `cache@v4`, `upload-artifact@v4` | `.github/workflows/test-devchef.yml` | first-party, tag-pinned |
| `nkoppel/push-files-to-another-repository@v1.1.4` | `.github/workflows/ci.yml` | third-party action that receives a repo-write token; consider pinning to a commit SHA |
