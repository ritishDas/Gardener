import fs from "fs/promises";
import path from "path";
import { build } from "esbuild";

const RESERVED_FOLDERS = new Set(["components", "assets"]);

async function collectRouteEntries(routesDir) {
  const results = [];

  async function walk(currentDir, segments) {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    const hasEjs = entries.some((e) => e.isFile() && e.name === "index.ejs");
    const hasJs = entries.some((e) => e.isFile() && e.name === "index.js");

    if (hasEjs && segments.length > 0) {
      results.push({
        routeSlug: segments.join("/"),
        jsPath: hasJs ? path.join(currentDir, "index.js") : null,
      });
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith(".") || RESERVED_FOLDERS.has(entry.name)) continue;
      await walk(path.join(currentDir, entry.name), [...segments, entry.name]);
    }
  }

  await walk(routesDir, []);
  return results;
}

async function stripDevFilesFromRoutes(routesDir) {
  const entries = await fs.readdir(routesDir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(routesDir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "components") {
        await fs.rm(fullPath, { recursive: true, force: true });
      } else if (entry.name !== "assets") {
        await stripDevFilesFromRoutes(fullPath);
      }
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      await fs.rm(fullPath, { force: true });
    }
  }
}

export default async function buildHelper() {
  const src = path.resolve("src", "frontend");
  const dest = path.resolve("build", "frontend");

  await fs.rm(dest, { recursive: true, force: true });
  await fs.cp(src, dest, { recursive: true });

  await fs.rm(path.join(dest, "template"), { recursive: true, force: true });

  const routesDir = path.join(dest, "routes");
  const tempEntryDir = path.join(dest, ".bundle_entries");
  const bundleDir = path.join(dest, "static", "bundle");

  await fs.mkdir(tempEntryDir, { recursive: true });
  await fs.mkdir(bundleDir, { recursive: true });

  const routes = await collectRouteEntries(routesDir);
  const entryPoints = {};

  for (const route of routes) {
    const entryFile = path.join(tempEntryDir, `${route.routeSlug}.js`);
    await fs.mkdir(path.dirname(entryFile), { recursive: true });

    const imports = [
      `import ${JSON.stringify(path.join(dest, "static", "global.js"))};`,
    ];
    if (route.jsPath) {
      imports.push(`import ${JSON.stringify(route.jsPath)};`);
    }
    await fs.writeFile(entryFile, imports.join("\n"), "utf8");
    entryPoints[route.routeSlug] = entryFile;
  }

  if (Object.keys(entryPoints).length > 0) {
    await build({
      entryPoints,
      bundle: true,
      splitting: true,
      chunkNames: "chunks/[hash]",
      format: "esm",
      outdir: bundleDir,
      minify: true,
      plugins: [
        {
          name: "gardener-web-paths",
          setup(buildApi) {
            buildApi.onResolve({ filter: /^\/(static|routes|assets)\// }, (args) => ({
              path: path.join(dest, args.path.slice(1)),
            }));
          },
        },
      ],
    });
  }

  await fs.rm(tempEntryDir, { recursive: true, force: true });
  await stripDevFilesFromRoutes(routesDir);

  await fs.rm(path.join(dest, "static", "components"), { recursive: true, force: true });
  await fs.rm(path.join(dest, "static", "gardener.js"), { force: true });
  await fs.rm(path.join(dest, "static", "gardenerConfig.js"), { force: true });
  await fs.rm(path.join(dest, "static", "gardenerDev.js"), { force: true });
  await fs.rm(path.join(dest, "static", "global.js"), { force: true });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  buildHelper();
}
