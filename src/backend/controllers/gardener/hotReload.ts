import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import type { Request, Response } from "express";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ── Version token ─────────────────────────────────────────────
// Monotonically-increasing timestamp updated whenever a file
// in src/frontend/ changes. The frontend stores the first value
// it sees and reloads as soon as it receives a different one.
let version: number = Date.now();

// ── File watcher ──────────────────────────────────────────────
const watchTarget = path.resolve(__dirname, "..", "..", "..", "frontend");

let debounce: ReturnType<typeof setTimeout> | null = null;

if (process.env.NODE_ENV === "development") {
  fs.watch(watchTarget, { recursive: true }, (_event, filename) => {
    if (!filename) return;
    const normalized = filename.replaceAll("\\", "/");
    if (
      normalized.startsWith(".") ||
      normalized.startsWith("static/cache/") ||
      normalized.startsWith("assets/remote/")
    ) {
      return;
    }

    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => {
      version = Date.now();
    }, 100);
  });
  console.log(`[gardener] watching ${watchTarget} for changes…`);
}

// ── Route handler ─────────────────────────────────────────────
// GET /__gardener/hot-reload
// Returns { version: <number> }
export function hotReloadHandler(_req: Request, res: Response) {
  res.json({ version });
}
