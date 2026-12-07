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

<!-- Remote allowlisted image -> cached in assets/remote/betterway.jpg and static/cache/betterway_200x200.webp -->
<img src="/static/cache/betterway_200x200.webp?url=https://images.unsplash.com/photo-123" alt="Remote" />
```

## Validation & Limits

- **Filename pattern**: Must match `/^([a-zA-Z0-9._-]+)_(\d+)x(\d+)\.webp$/`. Invalid formats return `400`.
- **Dimension bounds**: Both `width` and `height` must be integers between `1` and `4096` (`MAX_DIMENSION = 4096`).
- **Path containment**: Resolved cache and remote destination paths are verified with `assertContainedPath()` to prevent directory traversal.

## Resolution Order

When `GET /static/cache/:name` is requested, `imageOptimiser` resolves the image in the following order:

1. **Cache hit**: Checks `static/cache/<name>` (or `static/cache/<routeSlug>/<name>` when `?route=` is provided). If present, serves the cached `.webp` immediately.
2. **Route-local assets** (if `?route=` is given): Searches `src/frontend/routes/<routeSlug>/assets/` for any file whose basename (without extension) equals `baseName`.
3. **Global assets**: Searches `src/frontend/assets/` for `<baseName>.*`.
4. **Cached remote downloads**: Searches `src/frontend/assets/remote/` for `<baseName>.*`.
5. **Remote download** (if `?url=` is given): Validates the URL against `GARDENER_IMAGE_DOMAINS`, fetches it, verifies the `content-type` header starts with `image/`, saves it to `src/frontend/assets/remote/<baseName><ext>`, and uses it as the source.
6. **Convert & Cache**: Calls `generateWebP(inputPath, outputPath, width, height)` and responds with the generated `.webp` file.

If no local file is found and `?url=` is omitted, the endpoint returns `404`.

## Sharp Processing Behavior

Implemented in `src/backend/libs/generateWebp.ts`:

```ts
await sharp(inputPath)
  .resize(width, height, {
    fit: "inside",
    withoutEnlargement: true,
  })
  .webp({ quality: 100 })
  .toFile(outputPath);
```

- `fit: "inside"` preserves aspect ratio so the image fits within `width x height`.
- `withoutEnlargement: true` avoids upscaling images smaller than the requested dimensions.
- Encodes to WebP at `quality: 100`.

## Remote Image Security (`GARDENER_IMAGE_DOMAINS`)

Remote image fetching enforces SSRF protections:

- Only `http:` and `https:` protocols are accepted.
- Hostnames must match a domain listed in the `GARDENER_IMAGE_DOMAINS` environment variable (comma-separated). Subdomains of an allowlisted domain are automatically allowed (`hostname === domain || hostname.endsWith("." + domain)`).
- If `GARDENER_IMAGE_DOMAINS` is empty or unset, all remote downloads are rejected with `400`.
- Requests use `redirect: "error"` (to prevent open-redirect bypasses) and `AbortSignal.timeout(10_000)` (10-second timeout).
- Responses whose `content-type` does not start with `image/` are rejected.

> **Note**: In development mode, `hotReload.ts` explicitly ignores changes inside `static/cache/` and `assets/remote/` so on-demand image optimization does not trigger spurious page reloads.
