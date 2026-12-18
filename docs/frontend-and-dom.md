# Frontend, DOM & Dev Tools

Gardener provides a lightweight, zero-dependency client-side DOM library (`src/frontend/static/gardener.js`), an optional developer toolkit (`src/frontend/static/gardenerDev.js`), an in-browser overlay, and polling-based hot reload.

## Core DOM Library (`gardener.js`)

Import helpers from `/static/gardener.js` in any route script (`routes/<slug>/index.js`):

```js
import {
  gardener,
  fetchElement,
  appendElement,
  createElement,
  insertText,
  replaceElement,
} from "/static/gardener.js";
```

### `gardener(template, ...values)`

Builds and returns an `HTMLElement`, `SVGElement`, or `DocumentFragment` (when multiple root elements are provided) from an HTML-like XML template literal or string. If an existing DOM node (`nodeType === 1` or `11`) is passed, it is returned directly.

#### Usage Forms

- **Tagged template literal (recommended)**: Supports dynamic text/DOM/array interpolations, dynamic attribute values, and inline function event handlers.
  ```js
  const card = gardener`
    <div class="p-6 bg-white rounded-xl shadow">
      <h2 class="text-xl font-bold">${title}</h2>
      <button type="button" data-action="greet" class="mt-4 px-4 py-2 bg-blue-600 text-white rounded" onclick=${() => alert("Clicked!")}>
        Click me
      </button>
    </div>
  `;

  replaceElement("#main", card);
  ```
- **XML/HTML string**: Useful for static markup without dynamic bindings.
  ```js
  const badge = gardener('<span class="px-2 py-1 bg-green-100 text-green-800 rounded">Active</span>');
  ```
- **DOM Node passthrough**: `gardener(existingElement)` returns `existingElement` unchanged.

#### HTML-Like XML Syntax & Features

| Feature | Syntax / Behavior |
| :--- | :--- |
| **Tags & Nesting** | Standard HTML and XML tags (`<div>...</div>`), comments (`<!-- ... -->`), and multiple root siblings (returned as a `DocumentFragment`). |
| **Attributes** | Double-quoted (`class="a b"`), single-quoted (`class='a b'`), unquoted (`type=button`), and valueless boolean attributes (`disabled`, `checked`, `required`). |
| **Dynamic Attributes** | Interpolate strings, numbers, booleans (`false`/`null`/`undefined` omit the attribute; `true` sets a boolean attribute), class arrays (`class=${["p-4", "bg-white"]}`), or style objects (`style=${{ color: "red" }}`). |
| **Event Listeners** | Pass functions via `onclick=${fn}`, `onsubmit=${fn}`, `on:event=${fn}`, or `@event=${fn}` (attached with `addEventListener`). |
| **Dynamic Children** | Interpolate strings/numbers (safely inserted as `Text` nodes, preventing XML/HTML injection), DOM `Node` instances, or nested arrays. `null`, `undefined`, and booleans are skipped. |
| **Void & Self-Closing Tags** | Both XML self-closing syntax (`<div />`, `<input name="page" />`, `<path d="..." />`) and HTML void tags without a slash (`<input name="page">`, `<br>`, `<img src="...">`) are supported. |
| **SVG Support** | `<svg>` and its descendants (as well as standalone SVG tags like `path`, `circle`, `rect`, `line`, `polygon`, `polyline`, `ellipse`, `g`, `defs`, `clipPath`, `use`, `linearGradient`, `radialGradient`, `stop`, `mask`, `pattern`, `symbol`, `marker`, `tspan`, `foreignObject`) are created with `document.createElementNS('http://www.w3.org/2000/svg', tagName)`, preserving exact tag and attribute casing (e.g. `viewBox`, `clipPath`). |

### Other Helpers in `gardener.js`

- **`fetchElement(selector)`**: Wrapper around `document.querySelector(selector)`. Logs a console warning if no element matches.
- **`appendElement(parent, child)`**: Accepts a CSS selector string or DOM `Element` for `parent`, then appends `child`. Shows the `gardenerError` modal if either argument is missing.
- **`createElement(type, classname)`**: Creates an element with `document.createElement(type)` and adds `classname` (array of strings) if provided.
- **`insertText(element, text)`**: Sets `element.textContent = text`.
- **`replaceElement(original, New)`**: Accepts a selector string or DOM `Element` for `original` and calls `original.replaceWith(New)`.

### Error Modal (`errorBox.js`)

`gardenerError(error)` (defined in `src/frontend/static/components/gardener/errorBox.js`) logs errors with `console.error(error)` in non-dev mode (`mode !== 'dev'`) and displays a centered fixed alert modal with a **Dismiss** button **only** when `mode === 'dev'` whenever `gardener()`, `appendElement()`, `createElement()`, `replaceElement()`, or `gardenerDev.js` helpers catch an error.

---

## Mode Detection (`gardenerConfig.js`)

`src/frontend/static/gardenerConfig.js` reads `#node_env` rendered by the EJS template using a null-safe, fail-closed check (defaults to `'prod'` if `#node_env` is missing or `NODE_ENV` is unset):

```js
export const mode =
  fetchElement('#node_env')?.textContent?.trim() === 'development'
    ? 'dev'
    : 'prod';
```

---

## Developer Toolkit (`gardenerDev.js`)

Import from `/static/gardenerDev.js`:

```js
import { log, parser, parserWindow, addEl, State } from "/static/gardenerDev.js";
```

When `mode === 'dev'`, importing `gardenerDev.js` lazily loads dev-only modules via dynamic `import(...)`:
1. Loads `pageOverlayBtn.js` and mounts the floating **GR** overlay button (`addPagebtn`) onto `<body>`.
2. Loads `hotReloadbtn.js` and starts hot-reload polling (`startHotReload()`).

Because `pageOverlayBtn.js`, `hotReloadbtn.js`, and `parserWindow.js` are dynamically imported behind `mode === 'dev'`, esbuild splits them into separate lazy chunks under `static/bundle/chunks/` that production pages never fetch.

### `State`

A minimal reactive observable container:

```js
const count = new State(0);

const render = (val) => {
  insertText(fetchElement("#counter"), `Count: ${val}`);
};

count.registerCb(render); // Immediately invokes render(0) and subscribes
count.setTo(1);           // Updates value to 1 and notifies all subscribers
count.unregisterCb(render);
```

- `new State(initialValue)`
- `registerCb(cb)` — Calls `cb(this.value)` immediately and adds `cb` to subscribers.
- `unregisterCb(cb)` — Removes `cb` from subscribers.
- `setTo(val)` — Sets `this.value = val` and invokes all subscribed callbacks with `val`.

### `parser(element, isParent = true)` & `parserWindow(text)`

Available only when `mode === 'dev'`. Converts an existing live DOM element (passed as a selector string or `Element`) into a formatted `gardener()`-compatible XML string and lazily imports `parserWindow.js` to display it in a modal with **Copy Component** and **Close** buttons (`parser()` still synchronously returns the XML string). Useful for migrating static HTML snippets into `gardener` template literals.

### `addEl(parent, event, fun)`

Convenience wrapper that resolves `parent` (selector string or `Element`) and attaches `addEventListener(event, fun)`, reporting errors via `gardenerError`.

### `log(target)`

Shorthand for `console.log(target)`.

---

## Dev Overlay (`pageOverlayBtn.js`)

When `mode === 'dev'`, a floating black **GR** button appears in the bottom-right corner. Hovering over it opens a menu with two actions:

1. **New Page**: Opens a dialog prompting for a route path (e.g. `/about`), posts to `POST /addpage`, and redirects the browser to the newly created route.
2. **Save Template**: Reads `#routePath` (falling back to `#fileName`) and posts `{ path }` to `POST /savetemplate`, saving the current page's `index.ejs` as a reusable template in `src/frontend/template/`.

---

## Hot Reload

- **Backend (`src/backend/controllers/gardener/hotReload.ts`)**: When `NODE_ENV === "development"`, watches `src/frontend/` recursively via `fs.watch` (debounced at `100ms`). Updates an in-memory `version` timestamp on changes while ignoring hidden files (`.`), `static/cache/`, and `assets/remote/`.
- **Frontend (`src/frontend/static/components/gardener/hotReloadbtn.js`)**: Polls `GET /__gardener/hot-reload` every `500ms`. Captures the initial `version` and triggers `window.location.reload()` whenever `version` changes.

---

## Global Script & Styling

- **`src/frontend/static/global.js`**: Bundled before every route's `index.js` in production and static builds, and loaded via `<script type='module' src='/static/global.js'>` in dev mode. Put site-wide client initialization here.
- **Tailwind CSS v4 (`src/frontend/tailwind.css`)**: Uses `@import "tailwindcss";`. Compiled to `src/frontend/static/style.css` during `pnpm dev` and minified during `pnpm build`.
- **Custom CSS (`src/frontend/static/style2.css`)**: Loaded alongside `style.css` for custom keyframes/styles (includes an example `.notification` drop animation).

## IDE Path Aliases (`jsconfig.json`)

`jsconfig.json` enables `checkJs: true` for `src/frontend/static/**/*.js` and `src/frontend/routes/**/*.js` and maps web-root imports so editors and TypeScript understand Gardener's browser paths:

- `/static/*` -> `src/frontend/static/*`
- `/routes/*` -> `src/frontend/routes/*`
