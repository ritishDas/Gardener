# API Reference

## HTTP Endpoints

### Page Routes (Dev & Production)

#### `GET /` and `GET /<routeSlug>`

Registered dynamically at startup (and on `POST /addpage`) from `src/frontend/routes/<slug>/index.ejs`.

- **Response**: `200 OK` (`text/html`) rendered via EJS with locals `{ fileName, routeSlug, routePath }`.

---

### Health & Error Responses (Dev & Production)

#### `GET /health`

- **Response**: `200 OK` (`application/json`) — `{ "ok": true }`.

#### Unmatched Routes & Server Errors

- **`404 Not Found`**: `{ "success": false, "message": "Not Found" }`.
- **`500 Internal Server Error`**: `{ "success": false, "message": "Internal Server Error" }` when `NODE_ENV !== "development"` (includes `err.message` in development).

---

### Image Optimization (Dev & Production)

#### `GET /static/cache/:name`

Controller: `imageOptimiser` (`src/backend/controllers/gardener/imageOptimiser.ts`).

- **Path Parameter**:
  - `name`: Must match `^([a-zA-Z0-9._-]+)_(\d+)x(\d+)\.webp$`, with `1 <= width, height <= 4096`. In non-dev mode, uncached requests must also match `GARDENER_IMAGE_SIZES` (defaults to `50,100,150,200,320,480,640,800,1024,1280,1600,1920`).
- **Query Parameters**:
  - `route` *(optional)*: Route path (e.g. `/about`) to check `routes/<slug>/assets/` and isolate cache under `static/cache/<slug>/`. Invalid routes return `400`.
  - `url` *(optional, development only)*: Remote `http:`/`https:` image URL from a domain listed in `GARDENER_IMAGE_DOMAINS` (max `10 MiB`, atomic write, hashed filename). Rejected with `403` when `NODE_ENV !== "development"`.
- **Responses**:
  - `200 OK`: WebP image file (`image/webp`) with `Cache-Control: public, max-age=31536000, immutable` (concurrent misses for the same `outputPath` are deduplicated in memory).
  - `400 Bad Request`: `{ error: string }` (invalid filename format, dimensions out of range or not allowed in production, invalid URL/domain, or invalid `route`) or `{ success: false, message: "invalid path" }`.
  - `403 Forbidden`: `{ error: "On-demand remote image downloads are disabled in production." }`.
  - `404 Not Found`: `{ error: "Source image not found. Provide ?url=<imageUrl> to use a remote source." }`.
  - `500 Internal Server Error`: `{ error: "Image optimisation failed" }`.

---

### Development-Only Endpoints

Mounted in `src/backend/routes/gardener.route.ts` **only when `NODE_ENV === "development"`** (fail closed when `NODE_ENV` is unset).

#### `POST /addpage`

Controller: `addPage` (`src/backend/controllers/gardener/addPage.ts`).

Creates a new file-based route directory (`src/frontend/routes/<slug>/`) with `index.ejs` and `index.js`, and registers the route immediately in the active Express router.

- **Request Body** (`application/json`, validated with Zod):
  ```json
  {
    "page": "/about"
  }
  ```
- **Responses**:
  - `200 OK`:
    ```json
    {
      "success": true,
      "routePath": "/about",
      "routeSlug": "about"
    }
    ```
  - `400 Bad Request`: `{ "success": false, "msg": "<validation or path error>" }`
  - `409 Conflict`: `{ "success": false, "msg": "Route \"/about\" already exists." }`

#### `POST /savetemplate`

Controller: `saveTemplate` (`src/backend/controllers/gardener/saveTemplate.ts`).

Saves an existing route's `index.ejs` as a reusable template in `src/frontend/template/` (stripping its `/routes/<routeSlug>/index.js` script line).

- **Request Body** (`application/json`, validated with Zod):
  ```json
  {
    "path": "/about"
  }
  ```
  (`"index"` is treated as `"/"` and saves to `template/template.ejs`; other routes save to `template/<routeSlug>.ejs`.)
- **Responses**:
  - `200 OK`: `{ "message": "Template Saved Successfully" }`
  - `400 Bad Request`: `{ "message": "<validation error>" }`
  - `500 Internal Server Error`: `{ "message": "Something went wrong" }`

#### `GET /__gardener/hot-reload`

Controller: `hotReloadHandler` (`src/backend/controllers/gardener/hotReload.ts`).

- **Response**: `200 OK`
  ```json
  {
    "version": 1733558400000
  }
  ```
  `version` updates whenever a non-ignored file in `src/frontend/` changes.

---

## Backend Module Reference

### `src/backend/libs/routeUtils.ts`

- **`assertContainedPath(baseDir: string, targetPath: string): string`**
  Resolves `targetPath` and throws if it escapes `baseDir`.
- **`normalizeRoutePath(rawPath: string): string`**
  Validates segments against `/^[a-zA-Z0-9_-]+$/`, rejects `/index` and reserved segment names (`components`, `assets`), and returns canonical `/...` path.
- **`routePathToSlug(routePath: string): string`**
  Maps `"/"` to `"index"` and strips leading `/` from other paths.
- **`routePathToDir(routesDir: string, routePath: string): string`**
  Maps a canonical route path to its contained directory on disk.
- **`discoverRoutes(routesDir: string): Promise<DiscoveredRoute[]>`**
  Recursively discovers all routes containing `index.ejs`.

### `src/backend/routes/routeRegistry.ts`

- **`frontendRouter: Router`** — Shared Express router mounted by `server.ts`.
- **`registerPageRoute(routePath: string): void`** — Idempotently mounts a `GET` handler for `routePath`.
- **`isRouteRegistered(routePath: string): boolean`** — Checks whether `routePath` is already registered.

### `src/backend/libs/generateWebp.ts`

- **`generateWebP(inputPath: string, outputPath: string, width: number, height: number): Promise<void>`**
  Creates parent directories if needed, resizes with Sharp (`fit: "inside"`, `withoutEnlargement: true`), encodes WebP (`quality: 82`), and writes atomically via a `.tmp` file + `rename` to `outputPath`.
