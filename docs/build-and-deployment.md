# Build & Deployment

Gardener supports three execution modes: **Development** (`pnpm dev`), **Production Express Server** (`pnpm build` + `pnpm start`), and **Static Export** (`pnpm static`).

## NPM Scripts

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `dev` | `concurrently "cross-env NODE_ENV=development tsx watch src/backend/server.ts" "tailwindcss -w -i src/frontend/tailwind.css -o src/frontend/static/style.css"` | Runs backend watcher and Tailwind CSS compiler in watch mode. |
| `build` | `tailwindcss -i src/frontend/tailwind.css -o src/frontend/static/style.css --minify && tsc && node buildHelper.js` | Builds minified CSS, compiles backend TS to `build/backend/`, and bundles/cleans frontend into `build/frontend/`. |
| `start` | `cross-env NODE_ENV=production node build/backend/server.js` | Starts the compiled production Express server. |
| `static` | `cross-env NODE_ENV=production tsx src/backend/controllers/gardener/createStatic.ts` | Generates a standalone static site in `src/frontendStatic/`. |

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

In production (`NODE_ENV === "production"`), EJS templates load `/static/bundle/<routeSlug>.js`, and `gardener.route.ts` disables `/addpage`, `/savetemplate`, and `/__gardener/hot-reload`.

---

## Static Site Generation (`createStatic.ts`)

Running `pnpm static` executes `src/backend/controllers/gardener/createStatic.ts` to emit a self-contained static site into `src/frontendStatic/`:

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

## Express Server Static Serving (`server.ts`)

`src/backend/server.ts` resolves `frontendDir` relative to `__dirname` (`../frontend`), so it works seamlessly from both `src/backend/server.ts` (dev) and `build/backend/server.js` (prod):

- `/static` serves `<frontendDir>/static`
- `/assets` serves `<frontendDir>/assets`
- `/routes` serves only `*/assets/*` paths (and `*.js` files when `NODE_ENV !== "production"`), keeping `.ejs` templates private.

---

## Configuration Files

- **`tsconfig.json`**: Compiles `src/backend/` (`module: "nodenext"`, `target: "esnext"`, `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `verbatimModuleSyntax: true`) to `build/backend/`.
- **`jsconfig.json`**: Enables `checkJs: true` with `module: "ESNext"` and `moduleResolution: "Bundler"` for frontend JavaScript files and `/static/*`, `/routes/*` path aliases.
- **`pnpm-workspace.yaml`**: Configures `allowBuilds` (`@parcel/watcher: false`, `esbuild: false`, `sharp: false`). If installing on a new environment where native binaries for `sharp` or `esbuild` need build approval, update `pnpm-workspace.yaml` or approve via `pnpm approve-builds`.
