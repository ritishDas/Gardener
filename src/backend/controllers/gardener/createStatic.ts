import path from "path";
import fsp from "fs/promises";
import ejs from "ejs";
import { build, type Plugin } from "esbuild";
import { fileURLToPath } from "url";
import { discoverRoutes } from "../../libs/routeUtils.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const frontendDir = path.resolve(__dirname, "..", "..", "..", "frontend");

async function copyIfExists(src: string, dest: string) {
  try {
    await fsp.access(src);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.cp(src, dest, { recursive: true });
  } catch (err) {
    const error = err as NodeJS.ErrnoException;
    if (error.code !== "ENOENT") {
      throw err;
    }
  }
}

async function copyRouteCssFiles(srcDir: string, destDir: string) {
  let entries;
  try {
    entries = await fsp.readdir(srcDir, { withFileTypes: true });
  } catch (err) {
    const error = err as NodeJS.ErrnoException;
    if (error.code === "ENOENT") return;
    throw err;
  }

  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      if (
        entry.name.startsWith(".") ||
        entry.name === "components" ||
        entry.name === "assets"
      ) {
        continue;
      }
      await copyRouteCssFiles(srcPath, destPath);
    } else if (entry.isFile() && entry.name.endsWith(".css")) {
      await fsp.mkdir(path.dirname(destPath), { recursive: true });
      await fsp.copyFile(srcPath, destPath);
    }
  }
}

function createFrontendResolvePlugin(rootDir: string): Plugin {
  return {
    name: "gardener-web-paths",
    setup(buildApi) {
      buildApi.onResolve({ filter: /^\/(static|routes|assets)\// }, (args) => ({
        path: path.join(rootDir, args.path.slice(1)),
      }));
    },
  };
}

async function generateStatic() {
  const routesDir = path.join(frontendDir, "routes");
  const partialsDir = path.join(frontendDir, "partials");
  const tempEntryDir = path.resolve("src/tempfrontend");
  const finalOut = path.resolve("src/frontendStatic");

  await fsp.rm(tempEntryDir, { recursive: true, force: true });
  await fsp.rm(finalOut, { recursive: true, force: true });
  await fsp.mkdir(tempEntryDir, { recursive: true });
  await fsp.mkdir(finalOut, { recursive: true });

  const routes = await discoverRoutes(routesDir);
  const rendered: string[] = [];
  const entryPoints: Record<string, string> = {};

  for (const route of routes) {
    const html = await ejs.renderFile(
      route.ejsPath,
      {
        fileName: route.routeSlug,
        routeSlug: route.routeSlug,
        routePath: route.routePath,
      },
      {
        views: [routesDir, partialsDir],
      }
    );

    const targetDir =
      route.routePath === "/"
        ? finalOut
        : path.join(finalOut, ...route.routeSlug.split("/"));
    await fsp.mkdir(targetDir, { recursive: true });
    await fsp.writeFile(path.join(targetDir, "index.html"), html, "utf8");
    rendered.push(route.routePath);

    // Copy optional route-local assets/
    await copyIfExists(
      path.join(route.routeDir, "assets"),
      path.join(finalOut, "routes", ...route.routeSlug.split("/"), "assets")
    );

    // Prepare esbuild entry combining global.js and the route's index.js (if present)
    const entryFile = path.join(tempEntryDir, `${route.routeSlug}.js`);
    await fsp.mkdir(path.dirname(entryFile), { recursive: true });

    const imports: string[] = [
      `import ${JSON.stringify(path.join(frontendDir, "static", "global.js"))};`,
    ];
    try {
      await fsp.access(route.jsPath);
      imports.push(`import ${JSON.stringify(route.jsPath)};`);
    } catch {
      // route has no index.js
    }
    await fsp.writeFile(entryFile, imports.join("\n"), "utf8");
    entryPoints[route.routeSlug] = entryFile;
  }

  await copyRouteCssFiles(routesDir, path.join(finalOut, "routes"));

  await copyIfExists(
    path.join(frontendDir, "static", "cache"),
    path.join(finalOut, "static", "cache")
  );
  await copyIfExists(
    path.join(frontendDir, "static", "style.css"),
    path.join(finalOut, "static", "style.css")
  );
  await copyIfExists(
    path.join(frontendDir, "static", "style2.css"),
    path.join(finalOut, "static", "style2.css")
  );
  await copyIfExists(
    path.join(frontendDir, "assets"),
    path.join(finalOut, "assets")
  );

  if (Object.keys(entryPoints).length > 0) {
    const destBundleDir = path.join(finalOut, "static", "bundle");
    await fsp.mkdir(destBundleDir, { recursive: true });

    await build({
      entryPoints,
      bundle: true,
      splitting: true,
      chunkNames: "chunks/[hash]",
      format: "esm",
      outdir: destBundleDir,
      minify: true,
      plugins: [createFrontendResolvePlugin(frontendDir)],
    });
  }

  await fsp.rm(tempEntryDir, { recursive: true, force: true });

  console.log("Static pages generated:", rendered);
  console.log("Output directory:", finalOut);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  generateStatic().catch((err) => {
    console.error("Static build failed:", err);
    process.exit(1);
  });
}
