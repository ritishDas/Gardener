import type { Request, Response } from "express";
import crypto from "crypto";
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
const MAX_REMOTE_BYTES = 10 * 1024 * 1024;
const DEFAULT_ALLOWED_SIZES = [50, 100, 150, 200, 320, 480, 640, 800, 1024, 1280, 1600, 1920];
const inFlight = new Map<string, Promise<void>>();

function getAllowedSizes(): Set<number> {
  const raw = process.env.GARDENER_IMAGE_SIZES;
  if (!raw || !raw.trim()) {
    return new Set(DEFAULT_ALLOWED_SIZES);
  }
  const parsed = raw
    .split(",")
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= MAX_DIMENSION);
  return parsed.length > 0 ? new Set(parsed) : new Set(DEFAULT_ALLOWED_SIZES);
}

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

  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_REMOTE_BYTES) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`Remote image exceeds maximum size of ${MAX_REMOTE_BYTES} bytes.`);
    }
  }

  if (!response.body) {
    throw new Error("Remote response body is empty.");
  }

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_REMOTE_BYTES) {
      await reader.cancel().catch(() => {});
      throw new Error(`Remote image exceeds maximum size of ${MAX_REMOTE_BYTES} bytes.`);
    }
    chunks.push(Buffer.from(value));
  }

  const tmpPath = `${destPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await fsp.writeFile(tmpPath, Buffer.concat(chunks, totalBytes));
    await fsp.rename(tmpPath, destPath);
  } catch (err) {
    await fsp.rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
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
      try {
        const normalizedRoute = normalizeRoutePath(req.query.route);
        routeSlug = routePathToSlug(normalizedRoute);
        const routeDir = routePathToDir(routesDir, normalizedRoute);
        routeAssetsDir = path.join(routeDir, "assets");
      } catch (err) {
        return res.status(400).json({
          error: (err as Error).message || "Invalid route parameter.",
        });
      }
    }

    const sendCachedFile = (filePath: string) => {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      return res.sendFile(path.basename(filePath), { root: path.dirname(filePath) });
    };

    // ── 1. Serve from cache if already converted ────────────────────────────
    const baseCacheDir = path.join(frontendDir, "static", "cache");
    const targetCacheDir = routeSlug
      ? assertContainedPath(baseCacheDir, path.join(baseCacheDir, ...routeSlug.split("/")))
      : baseCacheDir;
    await fsp.mkdir(targetCacheDir, { recursive: true });

    const outputPath = assertContainedPath(targetCacheDir, path.join(targetCacheDir, name));

    try {
      await fsp.access(outputPath);
      return sendCachedFile(outputPath);
    } catch {
      // not cached → continue
    }

    const existingJob = inFlight.get(outputPath);
    if (existingJob) {
      await existingJob;
      return sendCachedFile(outputPath);
    }

    const isDev = process.env.NODE_ENV === "development";
    if (!isDev) {
      const allowedSizes = getAllowedSizes();
      if (!allowedSizes.has(width) || !allowedSizes.has(height)) {
        return res.status(400).json({
          error: "Requested image dimensions are not allowed in production.",
        });
      }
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

    const remoteUrlParam = req.query.url;
    const remoteUrlHash =
      typeof remoteUrlParam === "string" && remoteUrlParam
        ? crypto.createHash("sha256").update(remoteUrlParam).digest("hex").slice(0, 8)
        : null;

    if (!inputPath && remoteUrlHash) {
      inputPath = await findAssetInDir(remoteAssetsDir, `${baseName}-${remoteUrlHash}`);
    }

    if (!inputPath) {
      inputPath = await findAssetInDir(remoteAssetsDir, baseName!);
    }

    // ── 5. Validate remote URL if download is needed ────────────────────────
    let remoteDownload: { url: string; destPath: string } | null = null;
    if (!inputPath) {
      if (typeof remoteUrlParam !== "string" || !remoteUrlParam) {
        return res.status(404).json({
          error: "Source image not found. Provide ?url=<imageUrl> to use a remote source.",
        });
      }

      if (!isDev) {
        return res.status(403).json({
          error: "On-demand remote image downloads are disabled in production.",
        });
      }

      const urlCheck = isAllowedUrl(remoteUrlParam);
      if (!urlCheck.ok) {
        return res.status(400).json({ error: urlCheck.reason });
      }

      const urlPathname = new URL(remoteUrlParam).pathname;
      const remoteExt = path.extname(urlPathname) || ".jpg";
      const destFilename = `${baseName}-${remoteUrlHash}${remoteExt}`;
      const destPath = assertContainedPath(
        remoteAssetsDir,
        path.join(remoteAssetsDir, destFilename)
      );

      remoteDownload = { url: remoteUrlParam, destPath };
      inputPath = destPath;
    }

    // ── 6. Deduplicated download + convert & cache ──────────────────────────
    let job = inFlight.get(outputPath);
    if (!job) {
      const sourcePath = inputPath;
      job = (async () => {
        if (remoteDownload) {
          await downloadRemoteImage(remoteDownload.url, remoteDownload.destPath);
        }
        await generateWebP(sourcePath, outputPath, width, height);
      })();
      inFlight.set(outputPath, job);
      try {
        await job;
      } finally {
        inFlight.delete(outputPath);
      }
    } else {
      await job;
    }

    return sendCachedFile(outputPath);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Image optimisation failed" });
  }
}
