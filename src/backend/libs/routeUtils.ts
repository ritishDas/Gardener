import fsp from "fs/promises";
import path from "path";

export interface DiscoveredRoute {
  /** Express URL path, e.g. "/" or "/about" or "/blog/post" */
  routePath: string;
  /** Route slug relative to routesDir, e.g. "index" or "about" or "blog/post" */
  routeSlug: string;
  /** EJS view name relative to views root, e.g. "index/index" or "about/index" */
  viewName: string;
  /** Absolute path to the route directory */
  routeDir: string;
  /** Absolute path to the route's index.ejs */
  ejsPath: string;
  /** Absolute path to the route's index.js */
  jsPath: string;
}

const RESERVED_FOLDER_NAMES = new Set(["components", "assets"]);
const SEGMENT_REGEX = /^[a-zA-Z0-9_-]+$/;

/**
 * Ensures `targetPath` resolves strictly inside `baseDir`.
 */
export function assertContainedPath(baseDir: string, targetPath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  if (
    resolvedTarget !== resolvedBase &&
    !resolvedTarget.startsWith(resolvedBase + path.sep)
  ) {
    throw new Error("Invalid path: escapes allowed directory");
  }
  return resolvedTarget;
}

/**
 * Normalizes and validates a user-supplied route path (e.g. "about", "/about/", "/blog/post").
 * Returns a canonical Express route path like "/" or "/about" or "/blog/post".
 */
export function normalizeRoutePath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new Error("Route path is required");
  }

  if (trimmed === "/") {
    return "/";
  }

  const withoutSlashes = trimmed.replace(/^\/+|\/+$/g, "");
  if (!withoutSlashes) {
    return "/";
  }

  const segments = withoutSlashes.split("/").filter(Boolean);
  if (segments.length === 0) {
    return "/";
  }

  if (segments.length === 1 && segments[0] === "index") {
    throw new Error("Route '/index' is reserved for the root '/' route");
  }

  for (const segment of segments) {
    if (segment === "." || segment === ".." || !SEGMENT_REGEX.test(segment)) {
      throw new Error(
        `Invalid route segment "${segment}". Use only letters, numbers, '-' or '_'.`
      );
    }
    if (RESERVED_FOLDER_NAMES.has(segment)) {
      throw new Error(
        `Route segment "${segment}" is reserved for route components/assets folders.`
      );
    }
  }

  return `/${segments.join("/")}`;
}

/**
 * Converts a canonical route path ("/" or "/blog/post") to its slug ("index" or "blog/post").
 */
export function routePathToSlug(routePath: string): string {
  if (routePath === "/") return "index";
  return routePath.replace(/^\/+/, "");
}

/**
 * Resolves the dedicated directory on disk for a canonical route path.
 */
export function routePathToDir(routesDir: string, routePath: string): string {
  const slug = routePathToSlug(routePath);
  const targetDir = path.join(routesDir, ...slug.split("/"));
  return assertContainedPath(routesDir, targetDir);
}

/**
 * Recursively discovers all file-based routes under `routesDir`.
 * A directory is treated as a route if it contains `index.ejs`.
 * Directories named `components`, `assets`, or starting with `.` are skipped.
 */
export async function discoverRoutes(routesDir: string): Promise<DiscoveredRoute[]> {
  const routes: DiscoveredRoute[] = [];

  async function walk(currentDir: string, relativeSegments: string[]) {
    let entries;
    try {
      entries = await fsp.readdir(currentDir, { withFileTypes: true });
    } catch (err) {
      const error = err as NodeJS.ErrnoException;
      if (error.code === "ENOENT") return;
      throw err;
    }

    const hasIndexEjs = entries.some(
      (entry) => entry.isFile() && entry.name === "index.ejs"
    );

    if (hasIndexEjs && relativeSegments.length > 0) {
      const routeSlug = relativeSegments.join("/");
      const routePath = routeSlug === "index" ? "/" : `/${routeSlug}`;
      routes.push({
        routePath,
        routeSlug,
        viewName: `${routeSlug}/index`,
        routeDir: currentDir,
        ejsPath: path.join(currentDir, "index.ejs"),
        jsPath: path.join(currentDir, "index.js"),
      });
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith(".")) continue;
      if (RESERVED_FOLDER_NAMES.has(entry.name)) continue;

      await walk(path.join(currentDir, entry.name), [
        ...relativeSegments,
        entry.name,
      ]);
    }
  }

  await walk(path.resolve(routesDir), []);
  return routes;
}
