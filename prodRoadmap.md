# Gardener Production Roadmap (Bare Minimum)


---

## Guiding Principle

- Keep every fix **direct and transparent** inside the existing files.
- Prefer small, obvious guards (10–25 lines) over new subsystems or configuration DSLs.
- Keep documentation concise by fixing footguns in code rather than documenting workarounds.

---

## 1. P0 — Security & Runtime Correctness (Must Fix)

### 1.1 Fail-closed dev mode gating (`NODE_ENV`)
- **Problem:** `src/backend/routes/gardener.route.ts`, `src/backend/server.ts`, `src/backend/controllers/gardener/hotReload.ts`, and the `.ejs` templates check `NODE_ENV !== "production"`. If a host runs `node build/backend/server.js` directly with `NODE_ENV` unset, dev endpoints (`POST /addpage`, `POST /savetemplate`, `GET /__gardener/hot-reload`) and `/routes/*.js` become exposed in production (allowing arbitrary route/template file writes), and EJS templates request deleted dev scripts (`/static/global.js`, `/routes/*/index.js`).
- **Bare-minimum fix:**
  - Gate dev-only routes, `fs.watch`, and `/routes/*.js` static serving on `process.env.NODE_ENV === "development"` (fail closed).
  - Do the same in `src/frontend/template/template.ejs` and existing route `index.ejs` files: default to serving `/static/bundle/<%= routeSlug %>.js` unless `process.env.NODE_ENV === 'development'`.

### 1.2 Harden `GET /static/cache/:name` (`src/backend/controllers/gardener/imageOptimiser.ts`)
- **Problem:**
  1. **Concurrent write race:** Multiple simultaneous requests for an uncached image trigger parallel `downloadRemoteImage()` and `sharp(...).toFile(outputPath)` calls to the same file path, risking corrupt `.webp` files or `express.static` serving half-written files.
  2. **Unbounded remote download:** `downloadRemoteImage()` calls `await response.arrayBuffer()` with no size limit, allowing a huge remote image to OOM the Node process.
  3. **Cache/CPU DoS in production:** Any visitor can request arbitrary dimensions (`1..4096` × `1..4096`) and arbitrary `?url=` values on allowlisted domains with random `baseName`s, filling disk (`static/cache/`, `assets/remote/`) and saturating Sharp. Also, `?url=` lookups collide if two different URLs reuse the same `baseName`.
  4. **Status code bug:** An invalid `?route=` throws from `normalizeRoutePath()` into the `500` catch block instead of returning `400`.
- **Bare-minimum fix:**
  - Deduplicate in-flight conversions with an in-memory `Map<string, Promise<void>>` keyed by `outputPath`, and write Sharp output / remote downloads atomically via a `.tmp` file + `fsp.rename()`.
  - Enforce a max byte limit (e.g. `10 * 1024 * 1024` bytes) in `downloadRemoteImage()` using `Content-Length` + streaming byte count.
  - In production (`NODE_ENV !== "development"`), either disallow on-demand `?url=` downloads / restrict allowed image dimensions to a small preset list (or env-configured widths), or document pre-generating `/static/cache/` during build.
  - Validate `?route=` explicitly so invalid routes return `400`.

### 1.3 Safe production error handling (`src/backend/server.ts` & `src/frontend/static/gardener.js`)
- **Problem:**
  - `server.ts` returns `err.message` in JSON for all unhandled errors, leaking internal file paths or library errors in production, and has no explicit `404` handler.
  - `gardener.js` calls `gardenerError(error)` on DOM helper errors, which pops up a `⚠️ System Error` modal to end users in production.
- **Bare-minimum fix:**
  - In `server.ts`, add a simple `404` handler after `frontendRoute`, and in the error middleware return `"Internal Server Error"` for `500`s when `NODE_ENV !== "development"`.
  - In `gardener.js` (or `errorBox.js`), only show the UI modal when `mode === 'dev'`; in production log via `console.error(error)`.

### 1.4 Null-safe `gardenerConfig.js` (`src/frontend/static/gardenerConfig.js`)
- **Problem:** `fetchElement('#node_env').innerText` throws a `TypeError` and breaks the entire route JS bundle if a custom EJS page omits `<div id='node_env'>`. It also calls `console.log(mode)` on every production page load.
- **Bare-minimum fix:**
  - Use `fetchElement('#node_env')?.textContent?.trim() === 'production' ? 'prod' : 'dev'` (or `'dev'` only when `'development'`), and remove the unconditional `console.log(mode)`.

---

## 2. P1 — Build, Caching & Static Export Fixes

### 2.1 Fix the static asset caching trap (`src/backend/server.ts`)
- **Problem:** The commented-out snippet in `server.ts` applies `{ maxAge: '1y', immutable: true }` to all of `/static`. Because `/static/style.css`, `/static/style2.css`, and `/static/bundle/<routeSlug>.js` are **not** content-hashed, enabling `immutable` would pin stale CSS/JS in user browsers for a year across deploys.
- **Bare-minimum fix:**
  - Apply `maxAge: '1y', immutable: true` **only** to `/static/bundle/chunks` and `/static/cache` (content-hashed / dimension-keyed), and use short caching or ETag revalidation (`maxAge: 0` or `'1h'`) for `/static/style.css`, `/static/style2.css`, and `/static/bundle/*.js` (or add a `?v=<buildId>` query param in EJS).

### 2.2 Keep dev UI out of production bundles (`src/frontend/static/gardenerDev.js`)
- **Problem:** `addPage.ts` scaffolds every new `index.js` with `import { log, parser, addEl, State } from "/static/gardenerDev.js"`. Because `gardenerDev.js` has static top-level imports of `pageOverlayBtn.js`, `parserWindow.js`, and `hotReloadbtn.js`, esbuild bundles all dev overlay UI into production route bundles.
- **Bare-minimum fix:**
  - Load `pageOverlayBtn.js`, `parserWindow.js`, and `hotReloadbtn.js` with dynamic `import(...)` inside `if (mode === 'dev')` in `gardenerDev.js` (zero API change for users; esbuild splits them into separate lazy chunks that production pages never fetch).

### 2.3 Make `pnpm static` self-contained (`package.json` & `src/backend/controllers/gardener/createStatic.ts`)
- **Problem:** `pnpm static` does not run `tailwindcss --minify` before copying `style.css` (unlike `pnpm build`), so static exports can ship stale or unminified CSS. It also writes output inside `src/frontendStatic/` instead of `build/`.
- **Bare-minimum fix:**
  - Run `tailwindcss -i src/frontend/tailwind.css -o src/frontend/static/style.css --minify` at the start of the `static` script (or inside `createStatic.ts`).
  - Optionally move static output from `src/frontendStatic/` to `build/static/` so generated files stay out of `src/`.

### 2.4 Sensible WebP quality default (`src/backend/libs/generateWebp.ts`)
- **Problem:** `.webp({ quality: 100 })` produces unnecessarily large image files for production web delivery.
- **Bare-minimum fix:** Change default quality to `82` (or `80`–`85`).

---

## 3. P2 — Minimal Ops, Security Headers & Repo Hygiene

### 3.1 Minimal server hardening & lifecycle (`src/backend/server.ts`)
- Add `app.disable("x-powered-by")` and basic response headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`) via a tiny middleware (no heavy config needed).
- Add `GET /health` returning `200 { ok: true }` for reverse proxies, containers, and uptime checks.
- Handle `SIGTERM` and `SIGINT` to close the HTTP server cleanly (`server.close()`).
- Document or enable `app.set("trust proxy", 1)` when running behind a reverse proxy.

### 3.2 Environment, `.gitignore` & smoke checks
- **`.env.example`:** Add a tracked `.env.example` listing `PORT`, `NODE_ENV`, and `GARDENER_IMAGE_DOMAINS`.
- **`.gitignore`:** Ignore generated runtime/build artifacts currently untracked in `.gitignore`:
  - `src/frontend/static/style.css`
  - `src/frontend/static/cache/`
  - `src/frontend/assets/remote/`
  - `src/frontendStatic/`
  - `src/tempfrontend/`
- **Minimal verification (`package.json`):** Add a `"typecheck": "tsc --noEmit && tsc -p jsconfig.json --noEmit"` script and a small `node --test` smoke suite covering `routeUtils.ts`, `gardener.js` XML parsing, and `pnpm build` output (no test framework dependency required).
