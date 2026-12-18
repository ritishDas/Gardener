# Image Optimization

Gardener includes an on-demand image optimization pipeline powered by **Sharp** (`src/backend/controllers/gardener/imageOptimiser.ts` and `src/backend/libs/generateWebp.ts`). Images are resized and converted to WebP on first request and cached under `src/frontend/static/cache/`.

## URL Format

Request any image through `/static/cache/`:

```text
/static/cache/<baseName>_<width>x<height>.webp
```

### Optional Query Parameters

| Parameter | Description |
| :--- | :--- |
| `route` | Route path (e.g. `?route=/about` or `?route=/blog/post`) to look up the image inside that route's `assets/` folder and isolate its cache under `static/cache/<routeSlug>/`. |
| `url` | Remote image URL (`http://` or `https://`) to download and optimize if no matching local source file exists. |

### Examples

```html
<!-- Global asset: src/frontend/assets/favicon.png -> static/cache/favicon_50x50.webp -->
<img src="/static/cache/favicon_50x50.webp" alt="Logo" />

<!-- Route-local asset: src/frontend/routes/about/assets/hero.jpg -> static/cache/about/hero_800x600.webp -->
<img src="/static/cache/hero_800x600.webp?route=/about" alt="Hero" />

<!-- Remote allowlisted image (dev only) -> cached in assets/remote/betterway-<urlHash>.jpg and static/cache/betterway_200x200.webp -->
<img src="/static/cache/betterway_200x200.webp?url=https://images.unsplash.com/photo-123" alt="Remote" />
```

## Validation & Limits

- **Filename pattern**: Must match `/^([a-zA-Z0-9._-]+)_(\d+)x(\d+)\.webp$/`. Invalid formats return `400`.
- **Route parameter**: Invalid `?route=` values (traversal, reserved segments, bad characters) return `400`.
- **Dimension bounds**: Both `width` and `height` must be integers between `1` and `4096` (`MAX_DIMENSION = 4096`).
- **Production dimension allowlist**: When `NODE_ENV !== "development"`, uncached requests must use dimensions listed in `GARDENER_IMAGE_SIZES` (defaults to `50,100,150,200,320,480,640,800,1024,1280,1600,1920`). Pre-generated files already in `static/cache/` are always served regardless of dimensions.
- **Remote download size limit**: Capped at `10 MiB` (`MAX_REMOTE_BYTES = 10 * 1024 * 1024`), enforced via both `Content-Length` and a streaming byte counter.
- **Path containment**: Resolved cache and remote destination paths are verified with `assertContainedPath()` to prevent directory traversal.

## Resolution Order

When `GET /static/cache/:name` is requested, `imageOptimiser` resolves the image in the following order:

1. **Cache hit**: Checks `static/cache/<name>` (or `static/cache/<routeSlug>/<name>` when `?route=` is provided). If present, serves the cached `.webp` immediately with `Cache-Control: public, max-age=31536000, immutable`.
2. **In-flight deduplication**: If another request is already generating the same `outputPath`, awaits that shared promise instead of starting duplicate downloads or Sharp jobs.
3. **Production dimension check**: When `NODE_ENV !== "development"`, verifies `width` and `height` are in `GARDENER_IMAGE_SIZES` (returns `400` otherwise).
4. **Route-local assets** (if `?route=` is given): Searches `src/frontend/routes/<routeSlug>/assets/` for any file whose basename (without extension) equals `baseName`.
5. **Global assets**: Searches `src/frontend/assets/` for `<baseName>.*`.
6. **Cached remote downloads**: If `?url=` is provided, checks `src/frontend/assets/remote/` for `<baseName>-<urlHash>.*` (8-char SHA-256 hash of the URL) to avoid collisions across different URLs sharing the same `baseName`; then falls back to `<baseName>.*`.
7. **Remote download** (if `?url=` is given): Allowed **only** when `NODE_ENV === "development"` (returns `403` otherwise). Validates the URL against `GARDENER_IMAGE_DOMAINS`, fetches it with a `10 MiB` streaming cap, verifies the `content-type` header starts with `image/`, and writes atomically via a `.tmp` file + `rename` to `src/frontend/assets/remote/<baseName>-<urlHash><ext>`.
8. **Convert & Cache**: Calls `generateWebP(inputPath, outputPath, width, height)` (inside the shared in-flight promise) and responds with the generated `.webp` file and `Cache-Control: public, max-age=31536000, immutable`.

If no local file is found and `?url=` is omitted, the endpoint returns `404`.

## Sharp Processing Behavior

Implemented in `src/backend/libs/generateWebp.ts`:

```ts
const tmpPath = `${outputPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
await sharp(inputPath)
  .resize(width, height, {
    fit: "inside",
    withoutEnlargement: true,
  })
  .webp({ quality: 82 })
  .toFile(tmpPath);

await fsp.rename(tmpPath, outputPath);
```

- `fit: "inside"` preserves aspect ratio so the image fits within `width x height`.
- `withoutEnlargement: true` avoids upscaling images smaller than the requested dimensions.
- Encodes to WebP at `quality: 82`.
- Writes to a unique `.tmp` file and atomically renames to `outputPath` (cleaning up `tmpPath` on failure) so concurrent readers never see half-written files.

## Remote Image Security (`GARDENER_IMAGE_DOMAINS`)

Remote image fetching enforces SSRF and resource protections:

- On-demand `?url=` downloads are enabled **only** when `NODE_ENV === "development"` (non-dev requests return `403`).
- Only `http:` and `https:` protocols are accepted.
- Hostnames must match a domain listed in the `GARDENER_IMAGE_DOMAINS` environment variable (comma-separated). Subdomains of an allowlisted domain are automatically allowed (`hostname === domain || hostname.endsWith("." + domain)`).
- If `GARDENER_IMAGE_DOMAINS` is empty or unset, all remote downloads are rejected with `400`.
- Requests use `redirect: "error"` (to prevent open-redirect bypasses) and `AbortSignal.timeout(10_000)` (10-second timeout).
- Responses whose `content-type` does not start with `image/` or exceed `10 MiB` are rejected.
- Downloads are written atomically via a `.tmp` file + `rename` and keyed by `<baseName>-<urlHash><ext>`.

> **Note**: In development mode, `hotReload.ts` explicitly ignores changes inside `static/cache/` and `assets/remote/` so on-demand image optimization does not trigger spurious page reloads.
