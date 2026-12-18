# Routing & Templates

Gardener uses **file-based routing** rooted at `src/frontend/routes/`. Every route lives in its own dedicated directory containing an `index.ejs` file, an optional `index.js` entry script, and optional `components/` and `assets/` folders.

## Directory Convention

```text
src/frontend/routes/
├── index/                  # Maps to "/"
│   ├── index.ejs
│   ├── index.js
│   ├── components/         # Optional route-local JS modules (stripped in prod build)
│   └── assets/             # Optional route-local assets (served at /routes/index/assets/*)
├── about/                  # Maps to "/about"
│   ├── index.ejs
│   └── index.js
└── blog/
    └── my-post/            # Maps to "/blog/my-post"
        ├── index.ejs
        ├── index.js
        ├── components/
        └── assets/
```

### Discovery Rules (`discoverRoutes`)

Implemented in `src/backend/libs/routeUtils.ts`:

1. `discoverRoutes(routesDir)` recursively walks `src/frontend/routes/`.
2. A directory is registered as a route if it contains an `index.ejs` file and is **not** the top-level `routes/` directory itself (so `/` must be placed at `routes/index/index.ejs`).
3. Directories named `components` or `assets`, or starting with `.`, are skipped during route discovery.
4. `routes/index/index.ejs` maps to route path `/` (with `routeSlug = "index"`). Any other path `routes/<slug>/index.ejs` maps to `/<slug>`.

### Route Validation & Normalization (`normalizeRoutePath`)

User-supplied route paths (such as in `POST /addpage` or `POST /savetemplate`) are normalized and validated by `normalizeRoutePath()`:

- Leading and trailing slashes are trimmed and collapsed to a canonical `/segment/...` format.
- `/index` is **rejected** because `routes/index/` is reserved for the root `/` route.
- Each segment must match `/^[a-zA-Z0-9_-]+$/` (letters, numbers, `-`, and `_` only).
- Segments named `components` or `assets` are **rejected** as reserved folder names.
- All filesystem paths derived from routes are checked with `assertContainedPath()` to prevent directory traversal.

## Runtime Route Registration

At server startup (`src/backend/routes/gardener.route.ts`), Gardener discovers all existing routes and calls `registerPageRoute(routePath)` from `src/backend/routes/routeRegistry.ts`.

When a new route is created at runtime via `POST /addpage` in development mode, `registerPageRoute(routePath)` immediately mounts the new `GET` handler on the shared `frontendRouter` without requiring a server restart.

### EJS Template Locals

Every route `GET` handler renders `${routeSlug}/index` and passes the following template variables:

| Variable | Example (`/`) | Example (`/blog/post`) | Description |
| :--- | :--- | :--- | :--- |
| `routePath` | `"/"` | `"/blog/post"` | Canonical Express URL path |
| `routeSlug` | `"index"` | `"blog/post"` | Relative path inside `routes/` |
| `fileName` | `"index"` | `"blog/post"` | Alias for `routeSlug` |

Views are configured in `src/backend/server.ts` with both `src/frontend/routes` and `src/frontend/partials` in the Express `views` array, allowing routes to include shared partials from `src/frontend/partials/`.

## Route Assets & Scripts

In `src/backend/server.ts`, requests under `/routes/*` are filtered before reaching `express.static(routesDir)`:

- **Route-local assets**: Any file under a route's `assets/` folder (e.g., `/routes/about/assets/hero.png`) is served in both development and production.
- **Route-local scripts**: `.js` files inside `routes/` (e.g., `/routes/about/index.js` or `/routes/about/components/card.js`) are served **only** when `NODE_ENV === "development"` (fail closed when `NODE_ENV` is unset). In production, `buildHelper.js` bundles them into `/static/bundle/<routeSlug>.js` and strips the source `.js` and `components/` files.
- **EJS templates**: `.ejs` files under `routes/` are never served directly over HTTP.

## Templates (`src/frontend/template/`)

Templates live in `src/frontend/template/` and provide the HTML skeleton when creating new routes via `POST /addpage`.

### Template Resolution Order

When creating a route (e.g. `routeSlug = "blog/tech/post"`), `findTemplate(routeSlug)` in `src/backend/controllers/gardener/addPage.ts` checks for templates from most specific to least specific:

1. `src/frontend/template/blog/tech/post.ejs`
2. `src/frontend/template/blog/tech.ejs`
3. `src/frontend/template/blog.ejs`
4. `src/frontend/template/template.ejs` (default fallback)

### Saving a Template (`POST /savetemplate`)

In development mode, clicking **Save Template** in the floating **GR** overlay (or calling `POST /savetemplate` with `{ "path": "/blog" }`) copies `routes/blog/index.ejs` into `template/blog.ejs` (or `template/template.ejs` for `/` / `"index"`), automatically stripping the route-specific `<script type='module' src='/routes/<routeSlug>/index.js'></script>` line.

### Default Template Structure

`src/frontend/template/template.ejs` embeds hidden metadata elements used by client-side scripts (`gardenerConfig.js` and `pageOverlayBtn.js`) and switches script loading by environment:

```html
<body class="bg-slate-50 text-slate-900 font-sans">
  <div class='hidden' id='fileName'><%= routeSlug %></div>
  <div class='hidden' id='routePath'><%= routePath %></div>
  <div class='hidden' id='node_env'><%= process.env.NODE_ENV %></div>

  <div id='main'>
    hi
  </div>

<% if (process.env.NODE_ENV === 'development') { %>
  <script type='module' src='/static/global.js'></script>
  <!-- addPage injects: <script type='module' src='/routes/<routeSlug>/index.js'></script> -->
<% } else { %>
  <script type='module' src='/static/bundle/<%= routeSlug %>.js'></script>
<% } %>
</body>
```
