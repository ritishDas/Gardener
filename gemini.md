I scanned the project (src/backend, src/frontend, buildHelper.js, and config files) and ran TypeScript checks (tsc --noEmit passed; tsc -p jsconfig.json --
  noEmit failed with 2 config errors).
  Here are the issues found and what can be improved, grouped by priority.
  ──────
  ### 1. Security & Input Validation Issues

  • Arbitrary file write / path traversal in dev controllers:
      • addComponent writes req.body.component directly to path.join(frontendDir, ${filePath}) without validating that the resolved path stays inside
      static/components (or frontendDir). It also only creates static/components, so nested paths will fail with ENOENT.
      • saveTemplate passes req.body.path directly into views/${name}.ejs and template/template.${name}.ejs with no sanitization or path containment check.
  • **Code injection & partial writes in addPage**:
      • pagename is interpolated straight into gardener.route.ts at line 84 without validation or escaping.
      • The duplicate route check (if (routes.includes(pagename))) runs on line 80, after line 67 has already overwritten views/${name}.ejs.
      • zod is listed in package.json:21 but never used to validate req.body or params in any controller.
  • **SSRF / DoS risks & error leakage in imageOptimiser**:
      • downloadRemoteImage calls fetch(remoteUrl) with default redirect: 'follow', no timeout, and no max body size limit. An open redirect on an allowlisted
      domain in GARDENER_IMAGE_DOMAINS can bypass isAllowedUrl, and large responses are buffered entirely in memory via response.arrayBuffer().
      • width and height from name have no bounds (0 causes sharp to error; huge dimensions like 99999x99999 can spike CPU/memory), and outputPath / destPath
      aren't checked with path.resolve + prefix containment.
      • Line 154 exposes detail: String(err) in the HTTP 500 JSON response.
  • Entire frontend directory exposed as static files:
      • server.ts:20 mounts express.static(staticFiles) on src/frontend (or build/frontend), which exposes /views/_.ejs, /template/template._.ejs, /assets/...,
      /bundle/..., and /tailwind.css publicly over HTTP. Only static should be mounted under /static.
  ──────
  ### 2. Functional Bugs

  • **Inverted property-vs-attribute logic in gardener**:
      • propertyNames contains ['value', 'selected', 'muted', 'disabled', 'selectedIndex', 'volume'], and line 118 checks key in element && !propertyNames.
      has(key). The ! forces those properties onto setAttribute instead of DOM property assignment (e.g., disabled: false produces disabled="false", which
      keeps the element disabled; value only updates the default attribute rather than live input value; checked is missing from propertyNames).
  • **Unsafe cn and children handling in gardener / createElement**:
      • element.classList.add(...classname) throws if cn contains empty strings and splits into characters if a string is passed instead of an array.
      • gardener passes falsy entries in Dom.children (null, undefined, false) into gardener(child), triggering an error modal.
  • Script execution order reversed between dev & prod:
      • In bundle._.js:1-2 and addPage.ts:95, global.js runs before pages.<name>.js.
      • In addPage.ts:69, replaceLastOccurrence(viewPath, '<script', ...) inserts <script src="/static/pages/pages.${name}.js"> before global.js in
      template._.ejs:25, reversing the order in dev mode.
  • Dev overlay & parser UI issues:
      • pageOverlayBtn.js:15-24 redirects to input.page without checking response.ok or response.success, and races against tsx watch restarting the server
      after addPage writes to gardener.route.ts.
      • addPagebtn has fixed bottom-4 right-4 while its only child span has fixed bottom-22 right-2 (zero-size parent container, overlapping pagebtns at
      bottom-20 right-4), making hover (mouseenter/mouseleave) brittle. Neither dialog has a cancel/close button.
      • parserWindow.js:117-159 does not sanitize the component function name (hyphens or paths produce invalid JS syntax export function my-comp()), has no
      close button, and cleanStringAndList does fragile regex replacement on JSON strings.
  • Static build (createStatic.ts:12-113) pitfalls:
      • Writes output inside src/frontendStatic without cleaning old build artifacts first.
      • Splits HTML filenames on _ (split("_")), so any route segment containing an underscore gets turned into nested folders.
      • Does not pre-generate /static/cache/* images from assets/, and throws ENOENT if static/cache or static/style2.css doesn't exist.
      • Bundles each file individually without splitting: true (unlike buildHelper.js:30-38).
  • Hot reload false triggers:
      • hotReload.ts:12-26 uses process.cwd() (path.resolve('src', 'frontend')) instead of __dirname and watches all of src/frontend/—so writing to
      static/cache or assets/remote in imageOptimiser triggers a browser reload.
  ──────
  ### 3. Config, HTML & Dependency Issues

  • **Broken jsconfig.json:4-5**: Running tsc -p jsconfig.json --noEmit fails with TS5095 and TS5109 because "module": "NodeNext" cannot be paired with
  "moduleResolution": "Bundler".
  • Invalid HTML & wrong icon MIME in EJS templates:
      • In _.ejs:21-29 and template._.ejs:21-29, <script> tags are placed after </body>, and the .webp favicon uses type="image/svg+xml" instead of image/webp.
  • State / route sync:
      • routes.json:1-4 lists ["/", "/settings"], while gardener.route.ts only defines /. Because addPage checks routes.json, /settings is blocked even though
      it isn't registered.
  • Production bundle & dependency hygiene:
      • gardenerDev.js is imported directly in generated pages (addPage.ts:91), which bundles pageOverlayBtn.js (with top-level DOM creation side effects) and
      parserWindow.js into production JS even though mode === 'dev' prevents mounting them.
      • In package.json:15-33, @tailwindcss/cli is in dependencies instead of devDependencies, esbuild is in devDependencies despite being imported in
      createStatic.ts:4, and zod is unused.
      • tsconfig.json:19-36 enables "jsx": "react-jsx" and "declaration": true / "declarationMap": true for an Express app that uses neither.
      • pnpm-workspace.yaml:1-4 sets sharp: false and esbuild: false under allowBuilds, which can prevent native binary installation on fresh setups.

  ──────
  ### Recommended Improvements

  1. Harden backend inputs & static serving:
      • Use zod (already installed) to validate req.body and route params in addComponent, addPage, saveTemplate, and imageOptimiser, and enforce path.
      resolve(...) containment inside the intended directory.
      • Serve only static under /static (app.use('/static', express.static(path.join(staticFiles, 'static')))) and add a 404 handler in server.ts.
      • Add redirect: 'error' (or validate redirect targets), an AbortSignal.timeout, max byte limit, and dimension bounds to imageOptimiser.
  2. Replace code-generation route appending with data-driven routing:
      • Instead of appending TypeScript source strings to gardener.route.ts, register routes dynamically from routes.json (or scan views/). That eliminates
      code injection, prevents routes.json drift, and avoids tsx watch server restarts when adding a page.
  3. Fix gardener & separate dev-only JS:
      • Remove the ! on propertyNames.has(key) in gardener.js:118, add checked, filter falsy children (null/undefined/false), and normalize cn if a string is
      passed.
      • Load gardenerDev.js only in the dev branch of EJS templates (or dynamically import dev UI only when mode === 'dev') so dev overlay code isn't bundled
      into production.
  4. **Fix jsconfig.json, EJS HTML placement, and createStatic.ts**:
      • Set "module": "ESNext" with "moduleResolution": "Bundler" (or "NodeNext" for both) in jsconfig.json.
      • Move <script> tags inside <body> and fix the favicon type="image/webp".
      • Output static builds outside src/ (e.g. dist/static or build/static), clean before building, and ensure createStatic.ts pre-generates or copies
      assets/cache cleanly.


  If you'd like, I can start fixing these—let me know whether you want to tackle the security/bug fixes first or refactor the routing and build pipeline
  together.

