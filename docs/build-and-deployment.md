# Build & Deployment

Gardener supports three execution modes: **Development** (`pnpm dev`), **Production Express Server** (`pnpm build` + `pnpm start`), and **Static Export** (`pnpm static`).

## NPM Scripts

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `dev` | `concurrently "cross-env NODE_ENV=development tsx watch src/backend/server.ts" "tailwindcss -w -i src/frontend/tailwind.css -o src/frontend/static/style.css"` | Runs backend watcher and Tailwind CSS compiler in watch mode. |
| `build` | `tailwindcss -i src/frontend/tailwind.css -o src/frontend/static/style.css --minify && tsc && node buildHelper.js` | Builds minified CSS, compiles backend TS to `build/backend/`, and bundles/cleans frontend into `build/frontend/`. |
| `start` | `cross-env NODE_ENV=production node build/backend/server.js` | Starts the compiled production Express server. |
| `static` | `tailwindcss -i src/frontend/tailwind.css -o src/frontend/static/style.css --minify && cross-env NODE_ENV=production tsx src/backend/controllers/gardener/createStatic.ts` | Builds minified CSS and generates a standalone static site in `src/frontendStatic/`. |
| `typecheck` | `tsc --noEmit && tsc -p jsconfig.json --noEmit` | Typechecks backend TypeScript and frontend JSDoc/JS (`checkJs`). |
| `test` | `node --test tests/*.test.mjs` | Runs the zero-dependency smoke test suite against compiled build output and `gardener.js`. |

---

## Production Build (`buildHelper.js`)

Running `pnpm build` executes three steps:

1. **Tailwind CSS**: Compiles `src/frontend/tailwind.css` into minified `src/frontend/static/style.css`.
2. **TypeScript (`tsc`)**: Compiles `src/backend/**/*.ts` into `build/backend/` using `tsconfig.json`.
3. **Frontend Bundling (`buildHelper.js`)**:
   - Deletes and recreates `build/frontend/` by copying `src/frontend/`.
   - Removes `build/frontend/template/`.
   - Scans `build/frontend/routes/` for every directory containing `index.ejs` (ignoring `components`, `assets`, and `.`-prefixed directories).
   - Creates a temporary entry module per route combining `/static/global.js` and the route's `index.js` (if present).
   - Bundles all routes together using **esbuild**:
     - `bundle: true`
     - `splitting: true` (shared code extracted to `static/bundle/chunks/[hash].js`)
     - `format: "esm"`
     - `minify: true`
     - `outdir: "build/frontend/static/bundle"`
     - Resolves `/static/*`, `/routes/*`, and `/assets/*` imports relative to `build/frontend/`.
   - Strips dev-only files from `build/frontend/`:
     - All `components/` directories and `*.js` files inside `build/frontend/routes/`.
     - `static/components/`, `static/gardener.js`, `static/gardenerConfig.js`, `static/gardenerDev.js`, and `static/global.js`.
   - Dynamically imported dev UI modules (`pageOverlayBtn.js`, `hotReloadbtn.js`, `parserWindow.js` in `gardenerDev.js`) are split into separate lazy chunks under `static/bundle/chunks/` that production pages never fetch.

Dev mode is **fail-closed**: unless `NODE_ENV === "development"`, EJS templates default to `/static/bundle/<routeSlug>.js`, and `gardener.route.ts`, `hotReload.ts`, and `server.ts` disable `/addpage`, `/savetemplate`, `/__gardener/hot-reload`, `fs.watch`, and `/routes/*.js`.

---

## Static Site Generation (`createStatic.ts`)

Running `pnpm static` first compiles minified `src/frontend/static/style.css`, then executes `src/backend/controllers/gardener/createStatic.ts` to emit a self-contained static site into `src/frontendStatic/`:

1. Cleans and recreates `src/frontendStatic/`.
2. Discovers all routes in `src/frontend/routes/`.
3. Renders each route's `index.ejs` with `ejs.renderFile()` (passing `fileName`, `routeSlug`, `routePath` with `NODE_ENV=production` so templates reference `/static/bundle/<routeSlug>.js`):
   - `/` is written to `src/frontendStatic/index.html`.
   - `/<slug>` is written to `src/frontendStatic/<slug>/index.html`.
4. Copies each route's optional `assets/` directory to `src/frontendStatic/routes/<slug>/assets/`.
5. Copies `static/cache/`, `static/style.css`, `static/style2.css`, and global `assets/` (when present) into `src/frontendStatic/`.
6. Bundles `global.js` + each route's `index.js` into `src/frontendStatic/static/bundle/` with `esbuild` (`splitting: true`, `minify: true`, `format: "esm"`).

> **Note**: Pre-generate any required `/static/cache/*` WebP images before running `pnpm static` if your static host will not have the Express backend running `imageOptimiser`.

---

## Express Server Static Serving & Hardening (`server.ts`)

`src/backend/server.ts` resolves `frontendDir` relative to `__dirname` (`../frontend`), so it works seamlessly from both `src/backend/server.ts` (dev) and `build/backend/server.js` (prod):

- **Static caching (most-specific mounts first)**:
  - `/static/bundle/chunks` serves content-hashed ESM chunks with `maxAge: "1y", immutable: true`.
  - `/static/cache` serves cached WebP images with `maxAge: "1y", immutable: true`.
  - `/static` serves `<frontendDir>/static` with `maxAge: 0` (ETag revalidation so unhashed `style.css`, `style2.css`, and `static/bundle/<routeSlug>.js` are never pinned stale).
  - `/assets` serves `<frontendDir>/assets`.
  - `/routes` serves only `*/assets/*` paths (and `*.js` files **only** when `NODE_ENV === "development"`), keeping `.ejs` templates private.
- **Security headers & lifecycle**:
  - Disables `X-Powered-By` and sets `X-Content-Type-Options: nosniff` and `X-Frame-Options: SAMEORIGIN`.
  - Enables `app.set("trust proxy", 1)` when `TRUST_PROXY=1`.
  - Exposes `GET /health` returning `200 { ok: true }`.
  - Returns explicit `404` JSON responses for unmatched paths and hides `500` `err.message` details when `NODE_ENV !== "development"`.
  - Handles `SIGTERM` and `SIGINT` with `server.close()` (and a 10-second fallback exit timer).

---

## Environment Variables (`.env.example`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3000` | Port for the Express HTTP server. |
| `NODE_ENV` | *(unset → prod behavior)* | Set to `development` to enable dev endpoints, `fs.watch`, `/routes/*.js`, dev scripts, and the browser error modal. |
| `GARDENER_IMAGE_DOMAINS` | *(empty)* | Comma-separated allowlist of remote image domains (subdomains included automatically) for dev-mode `?url=` downloads. |
| `GARDENER_IMAGE_SIZES` | `50,100,150,200,320,480,640,800,1024,1280,1600,1920` | Comma-separated allowed dimensions for uncached `/static/cache/:name` requests in non-dev mode. |
| `TRUST_PROXY` | *(unset)* | Set to `1` when running behind a reverse proxy. |

---

## Configuration Files

- **`tsconfig.json`**: Compiles `src/backend/` (`module: "nodenext"`, `target: "esnext"`, `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `verbatimModuleSyntax: true`) to `build/backend/`.
- **`jsconfig.json`**: Enables `checkJs: true` with `module: "ESNext"` and `moduleResolution: "Bundler"` for frontend JavaScript files and `/static/*`, `/routes/*` path aliases.
- **`pnpm-workspace.yaml`**: Configures `allowBuilds` (`@parcel/watcher: false`, `esbuild: false`, `sharp: false`). If installing on a new environment where native binaries for `sharp` or `esbuild` need build approval, update `pnpm-workspace.yaml` or approve via `pnpm approve-builds`.
