/**
 * DevChef Dynamic Tool Loader
 * Loads tools from /core/tools/ and /tools/ directories
 */

import { ToolRegistry } from './registry.js';
import { getToolIndexFilename, mergeToolMetadata, normalizeToolIndexEntry } from './tool-metadata.js';


/**
 * Rewrite relative import specifiers inside inline tool modules so they can be
 * resolved from the blob URL we generate for dynamic imports.
 *
 * When we load HTML files and evaluate their <script type="module"> blocks via
 * Blob URLs, any relative specifiers (e.g. "../core/tool-utils.js") would break
 * because the blob URL doesn't have a hierarchical base. We rewrite those
 * specifiers to absolute URLs using the tool file path so the browser can load
 * the dependencies correctly.
 *
 * @param {string} scriptContent - Module source code to rewrite
 * @param {string} toolPath - Original path of the HTML file being processed
 * @returns {string} Updated module source code
 */
function rewriteModuleImports(scriptContent, toolPath) {
  if (!scriptContent || typeof scriptContent !== 'string') {
    return scriptContent;
  }

  let rewritten = scriptContent;

  try {
    const baseUrl = new URL(toolPath, window.location.href);

    const resolveSpecifier = (specifier) => {
      if (!specifier || (!specifier.startsWith('.') && !specifier.startsWith('/'))) {
        return specifier;
      }

      try {
        return new URL(specifier, baseUrl).href;
      } catch (error) {
        console.warn(`Failed to resolve specifier ${specifier} for ${toolPath}:`, error);
        return specifier;
      }
    };

    rewritten = rewritten
      .replace(/from\s+(['"])(\.{1,2}\/[^'")]+)\1/g, (match, quote, specifier) => {
        return match.replace(specifier, resolveSpecifier(specifier));
      })
      .replace(/import\s+(['"])(\.{1,2}\/[^'")]+)\1/g, (match, quote, specifier) => {
        return match.replace(specifier, resolveSpecifier(specifier));
      })
      .replace(/import\s*\(\s*(['"])(\.{1,2}\/[^'")]+)\1\s*\)/g, (match, quote, specifier) => {
        const resolved = resolveSpecifier(specifier);
        return `import(${quote}${resolved}${quote})`;
      });
  } catch (error) {
    console.warn(`Failed to rewrite module imports for ${toolPath}:`, error);
  }

  return rewritten;
}

// Track loading errors
const loadingErrors = [];

/**
 * Get all loading errors
 * @returns {Array} Array of error objects
 */
export function getLoadingErrors() {
  return loadingErrors;
}

/** Theme custom properties the app shell owns; tools must not redefine them. */
const APP_THEME_TOKEN = /^--(bg-|text-|border-|accent|surface|shadow-|font-|radius-|spacing-|success|error|warning|info)/;

/**
 * Keep page-level styling from a tool file inside the workspace.
 *
 * Tool styles are injected into #workspace while the tool is open. Single-file
 * tools also have to work when opened directly, so they declare `:root`, `html`
 * and `body` rules. Injected as-is those rules redefine the app's theme tokens
 * for the whole shell - which is why the dark theme stayed light whenever such
 * a tool was open. Here the app-owned tokens are dropped and the remaining
 * page-level selectors are rewritten to #workspace, so a tool keeps its own
 * custom properties and layout without overriding the shell.
 *
 * @param {string} css - Inline CSS from the tool file
 * @returns {string} CSS that is safe to inject into the workspace
 */
function scopeToolStyle(css) {
  if (!css || typeof css !== 'string') return '';

  const withoutAppTokens = css.replace(/:root\s*\{([^}]*)\}/g, (match, body) => {
    const kept = body
      .split(';')
      .map(declaration => declaration.trim())
      .filter(Boolean)
      .filter(declaration => !APP_THEME_TOKEN.test(declaration.split(':')[0].trim()));

    return kept.length ? `:root {\n  ${kept.join(';\n  ')};\n}` : '';
  });

  return withoutAppTokens.replace(/(^|[\s,{}>+~])(:root|html|body)(?=[\s,{:.[>+~])/g, '$1#workspace');
}

/**
 * Fetch a tool's HTML file and split it into manifest, template, styles and module source.
 * Throws a descriptive Error when the file is not a valid tool.
 * @param {string} path - Path to the tool HTML file
 * @returns {Promise<{manifest: object, templateHtml: string, style: string, scriptContent: string}>}
 */
async function readToolFiles(path) {
  const html = await fetch(path).then(r => {
    if (!r.ok) throw new Error(`Failed to load ${path}: ${r.status}`);
    return r.text();
  });

  const doc = new DOMParser().parseFromString(html, "text/html");

  const manifestScript = doc.querySelector('script[type="devchef-manifest"]');
  if (!manifestScript) throw new Error(`No manifest found in ${path}`);
  const manifest = JSON.parse(manifestScript.textContent);

  const template = doc.querySelector("template#tool-ui");
  if (!template) throw new Error(`No template found in ${path}`);
  const templateHtml = template.innerHTML;

  // Prefer the tool's own style block; #standalone-styles is chrome for opening the file
  // directly and is only used when the tool ships nothing else.
  let style = "";
  const styleTag = doc.querySelector("style:not(#standalone-styles)") || doc.querySelector("style");
  if (styleTag) style += scopeToolStyle(styleTag.innerHTML);

  const basePath = path.substring(0, path.lastIndexOf('/') + 1);
  const cssLinks = [...doc.querySelectorAll('link[rel="stylesheet"]')]
    .map(link => link.getAttribute('href'))
    .filter(Boolean);
  const cssParts = await Promise.all(cssLinks.map(async (href) => {
    try {
      const cssPath = basePath + href;
      return await fetch(cssPath).then(r => {
        if (!r.ok) throw new Error(`Failed to load CSS ${cssPath}: ${r.status}`);
        return r.text();
      });
    } catch (cssError) {
      console.warn(`Failed to load external CSS from ${href}:`, cssError);
      return '';
    }
  }));
  for (const css of cssParts) if (css) style += '\n' + css;

  const scriptTag = doc.querySelector('script[type="module"]');
  if (!scriptTag) throw new Error(`No module script found in ${path}`);

  let scriptContent;
  const scriptSrc = scriptTag.getAttribute('src');
  if (scriptSrc) {
    const jsPath = basePath + scriptSrc;
    try {
      scriptContent = await fetch(jsPath).then(r => {
        if (!r.ok) throw new Error(`Failed to load JS ${jsPath}: ${r.status}`);
        return r.text();
      });
    } catch (jsError) {
      throw new Error(`Failed to load external JS from ${scriptSrc}: ${jsError.message}`);
    }
  } else {
    scriptContent = scriptTag.textContent;
  }

  return { manifest, templateHtml, style, scriptContent };
}

/**
 * Register a tool without loading it.
 *
 * Startup only needs metadata, which `tools/index.json` carries (kept in sync with the tool
 * files by `npm run sync:index`). The HTML, styles and module are fetched on first use, or
 * ahead of time while the browser is idle, so startup no longer waits for 30+ requests.
 * Entries without a description fall back to reading the tool file eagerly.
 *
 * @param {string} path - Path to the tool HTML file
 * @param {object} indexMetadata - Normalized index.json entry
 * @returns {Promise<void>}
 */
async function loadTool(path, indexMetadata = {}) {
  try {
    let manifest;
    let eager = null;

    if (indexMetadata.id && indexMetadata.description) {
      manifest = mergeToolMetadata({}, { ...indexMetadata, path });
    } else {
      eager = await readToolFiles(path);
      manifest = mergeToolMetadata(eager.manifest, { ...indexMetadata, path });
    }

    let assetsPromise = eager ? Promise.resolve(eager) : null;
    let modulePromise = null;

    const entry = {
      manifest,
      templateHtml: eager ? eager.templateHtml : null,
      style: eager ? eager.style : '',
      module: null,
      loadAssets() {
        if (!assetsPromise) {
          assetsPromise = readToolFiles(path).catch((error) => {
            assetsPromise = null;
            loadingErrors.push({ path, error: error.message || String(error), toolName: manifest.name });
            throw error;
          });
        }
        return assetsPromise.then((files) => {
          entry.templateHtml = files.templateHtml;
          entry.style = files.style;
          return entry;
        });
      },
      // The module is evaluated on first use, not at startup. loadModule() is memoized.
      loadModule() {
        if (!modulePromise) {
          modulePromise = (async () => {
            await entry.loadAssets();
            const files = await assetsPromise;
            const source = rewriteModuleImports(files.scriptContent, path);
            const moduleUrl = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
            try {
              entry.module = await import(moduleUrl);
            } finally {
              URL.revokeObjectURL(moduleUrl);
            }
            return entry.module;
          })().catch((error) => {
            modulePromise = null;
            loadingErrors.push({ path, error: error.message || String(error), stack: error.stack, toolName: manifest.name });
            throw error;
          });
        }
        return modulePromise;
      }
    };
    ToolRegistry.register(entry);
  } catch (error) {
    console.error(`Failed to load tool from ${path}:`, error);
    loadingErrors.push({
      path,
      error: error.message || String(error),
      stack: error.stack
    });
  }
}

/**
 * Load tools from a directory using its index.json
 * @param {string} dir - Directory path
 * @returns {Promise<void>}
 */
async function loadToolsFromDirectory(dir) {
  try {
    const indexPath = `${dir}/index.json`;
    const response = await fetch(indexPath);

    if (!response.ok) {
      console.warn(`No index.json found at ${indexPath}`);
      return;
    }

    const toolFiles = await response.json();

    if (!Array.isArray(toolFiles)) {
      console.error(`Invalid index.json format at ${indexPath}`);
      return;
    }

    // Load all tools from this directory
    const loadPromises = toolFiles.map(entry => {
      const metadata = normalizeToolIndexEntry(entry);
      const file = getToolIndexFilename(entry);
      if (!file) {
        console.error(`Invalid tool entry in ${indexPath}:`, entry);
        return Promise.resolve();
      }
      return loadTool(`${dir}/${file}`, metadata);
    });
    await Promise.all(loadPromises);

  } catch (error) {
    console.error(`Failed to load tools from ${dir}:`, error);
  }
}

/**
 * Initialize and load all tools
 * @returns {Promise<void>}
 */
export async function initializeTools() {
  console.log("🔧 Initializing DevChef tools...");

  // Load built-in tools from /core/tools/
  await loadToolsFromDirectory('./core/tools');

  // Load user tools from /tools/
  await loadToolsFromDirectory('./tools');

  const loadedCount = ToolRegistry.all().length;
  console.log(`✓ Registered ${loadedCount} tool(s)`);

  return loadedCount;
}

/**
 * Reload a specific tool (useful for development)
 * @param {string} path - Path to tool file
 * @returns {Promise<void>}
 */
export async function reloadTool(path) {
  await loadTool(path);
}


/**
 * Evaluate a tool's module ahead of time so opening it is instant.
 * @param {string} id - Tool ID
 * @returns {Promise<object|null>}
 */
export function prefetchTool(id) {
  const tool = ToolRegistry.get(id);
  if (!tool) return Promise.resolve(null);
  if (tool.module) return Promise.resolve(tool.module);
  return tool.loadModule().catch(() => null);
}

/**
 * Warm every remaining tool module while the browser is idle, one at a time,
 * so a busy main thread is never held for more than a single module.
 * @param {string[]} [priority] - Tool IDs to warm first (recent tools)
 */
export function warmToolModules(priority = []) {
  const queue = [...new Set([...priority, ...ToolRegistry.tools.map((t) => t.manifest.id)])];
  const idle = window.requestIdleCallback || ((fn) => setTimeout(() => fn({ timeRemaining: () => 8 }), 60));
  const next = () => {
    const id = queue.shift();
    if (!id) return;
    prefetchTool(id).finally(() => idle(next, { timeout: 2000 }));
  };
  idle(next, { timeout: 3000 });
}
