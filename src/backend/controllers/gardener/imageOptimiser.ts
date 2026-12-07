import type { Request, Response } from "express";
import fsp from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import generateWebP from "../../libs/generateWebp.js";
import {
  assertContainedPath,
  normalizeRoutePath,
  routePathToDir,
  routePathToSlug,
} from "../../libs/routeUtils.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const frontendDir = path.resolve(__dirname, "..", "..", "..", "frontend");
const routesDir = path.join(frontendDir, "routes");

const MAX_DIMENSION = 4096;

function getAllowedDomains(): string[] {
  const raw = process.env.GARDENER_IMAGE_DOMAINS ?? "";
  return raw
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

function isAllowedUrl(rawUrl: string): { ok: true } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "Malformed URL." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, reason: "Only http/https URLs are allowed." };
  }

  const allowedDomains = getAllowedDomains();
  if (allowedDomains.length === 0) {
    return {
      ok: false,
      reason: "No allowed image domains configured. Set GARDENER_IMAGE_DOMAINS in your .env",
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  const isAllowed = allowedDomains.some(
    (domain) => hostname === domain || hostname.endsWith(`.${domain}`)
  );

  if (!isAllowed) {
    return { ok: false, reason: `Domain '${hostname}' is not in the allowed list.` };
  }

  return { ok: true };
}

async function downloadRemoteImage(
  remoteUrl: string,
  destPath: string
): Promise<void> {
  const response = await fetch(remoteUrl, {
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Remote fetch failed: ${response.status} ${response.statusText}`);
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.startsWith("image/")) {
    throw new Error(`Remote URL did not return an image (got: ${contentType})`);
  }

  const buffer = await response.arrayBuffer();
  await fsp.writeFile(destPath, Buffer.from(buffer));
}

async function findAssetInDir(dir: string, baseName: string): Promise<string | null> {
  try {
    const files = await fsp.readdir(dir, { withFileTypes: true });
    const match = files.find(
      (entry) => entry.isFile() && path.parse(entry.name).name === baseName
    );
    return match ? path.join(dir, match.name) : null;
  } catch (err) {
    const error = err as NodeJS.ErrnoException;
    if (error.code === "ENOENT") return null;
    throw err;
  }
}

export async function imageOptimiser(req: Request, res: Response) {
  try {
    const { name } = req.params;

    if (typeof name !== "string") {
      return res.status(400).json({ success: false, message: "invalid path" });
    }

    // name format: baseName_{width}x{height}.webp
    const match = name.match(/^([a-zA-Z0-9._-]+)_(\d+)x(\d+)\.webp$/);
    if (!match) {
      return res.status(400).json({ error: "Invalid image format. Expected: name_{w}x{h}.webp" });
    }

    const [, baseName, widthStr, heightStr] = match;
    const width = parseInt(widthStr!, 10);
    const height = parseInt(heightStr!, 10);

    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < 1 ||
      height < 1 ||
      width > MAX_DIMENSION ||
      height > MAX_DIMENSION
    ) {
      return res.status(400).json({
        error: `Image dimensions must be between 1 and ${MAX_DIMENSION}.`,
      });
    }

    let routeSlug: string | null = null;
    let routeAssetsDir: string | null = null;
    if (typeof req.query.route === "string" && req.query.route.trim()) {
      const normalizedRoute = normalizeRoutePath(req.query.route);
      routeSlug = routePathToSlug(normalizedRoute);
      const routeDir = routePathToDir(routesDir, normalizedRoute);
      routeAssetsDir = path.join(routeDir, "assets");
    }

    // ── 1. Serve from cache if already converted ────────────────────────────
    const baseCacheDir = path.join(frontendDir, "static", "cache");
    const targetCacheDir = routeSlug
      ? assertContainedPath(baseCacheDir, path.join(baseCacheDir, ...routeSlug.split("/")))
      : baseCacheDir;
    await fsp.mkdir(targetCacheDir, { recursive: true });

    const outputPath = assertContainedPath(targetCacheDir, path.join(targetCacheDir, name));

    try {
      await fsp.access(outputPath);
      return res.sendFile(path.basename(outputPath), { root: path.dirname(outputPath) });
    } catch {
      // not cached → continue
    }

    // ── 2. Locate source image in route assets/ (if ?route=... given) ───────
    let inputPath: string | null = null;
    if (routeAssetsDir) {
      inputPath = await findAssetInDir(routeAssetsDir, baseName!);
    }

    // ── 3. Locate source image in global assets/ ────────────────────────────
    const assetsDir = path.join(frontendDir, "assets");
    await fsp.mkdir(assetsDir, { recursive: true });

    if (!inputPath) {
      inputPath = await findAssetInDir(assetsDir, baseName!);
    }

    // ── 4. Check assets/remote/ if not found locally ────────────────────────
    const remoteAssetsDir = path.join(assetsDir, "remote");
    await fsp.mkdir(remoteAssetsDir, { recursive: true });

    if (!inputPath) {
      inputPath = await findAssetInDir(remoteAssetsDir, baseName!);
    }

    // ── 5. Download from remote URL if provided and still not found ──────────
    if (!inputPath) {
      const remoteUrl = req.query.url;

      if (typeof remoteUrl !== "string" || !remoteUrl) {
        return res.status(404).json({
          error: "Source image not found. Provide ?url=<imageUrl> to use a remote source.",
        });
      }

      const urlCheck = isAllowedUrl(remoteUrl);
      if (!urlCheck.ok) {
        return res.status(400).json({ error: urlCheck.reason });
      }

      const urlPathname = new URL(remoteUrl).pathname;
      const remoteExt = path.extname(urlPathname) || ".jpg";
      const destFilename = `${baseName}${remoteExt}`;
      const destPath = assertContainedPath(
        remoteAssetsDir,
        path.join(remoteAssetsDir, destFilename)
      );

      await downloadRemoteImage(remoteUrl, destPath);
      inputPath = destPath;
    }

    // ── 6. Convert & cache ───────────────────────────────────────────────────
    await generateWebP(inputPath, outputPath, width, height);

    return res.sendFile(path.basename(outputPath), { root: path.dirname(outputPath) });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Image optimisation failed" });
  }
}
