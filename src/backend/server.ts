// server.ts
import type { Request, Response, NextFunction } from "express";
import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import frontendRoute from "./routes/gardener.route.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const isDev = process.env.NODE_ENV === "development";
const frontendDir = path.resolve(__dirname, "..", "frontend");
const routesDir = path.join(frontendDir, "routes");
const partialsDir = path.join(frontendDir, "partials");

app.disable("x-powered-by");
if (process.env.TRUST_PROXY === "1") {
  app.set("trust proxy", 1);
}

app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  next();
});

app.get("/health", (_req: Request, res: Response) => {
  res.status(200).json({ ok: true });
});

app.set("views", [routesDir, partialsDir]);
app.set("view engine", "ejs");

// Immutable caching only for content-hashed chunks and dimension-keyed image cache
app.use(
  "/static/bundle/chunks",
  express.static(path.join(frontendDir, "static", "bundle", "chunks"), {
    maxAge: "1y",
    immutable: true,
  })
);
app.use(
  "/static/cache",
  express.static(path.join(frontendDir, "static", "cache"), {
    maxAge: "1y",
    immutable: true,
  })
);
app.use(
  "/static",
  express.static(path.join(frontendDir, "static"), {
    maxAge: 0,
  })
);

app.use("/assets", express.static(path.join(frontendDir, "assets")));

const routesStatic = express.static(routesDir);
app.use("/routes", (req: Request, res: Response, next: NextFunction) => {
  const normalized = path.posix.normalize(req.path);
  const isRouteAsset = /(^|\/)assets(\/|$)/.test(normalized);
  const isRouteCss = normalized.endsWith(".css");
  const isDevScript = isDev && normalized.endsWith(".js");

  if (!isRouteAsset && !isRouteCss && !isDevScript) {
    return next();
  }
  return routesStatic(req, res, next);
});

app.use(express.json());
app.use(frontendRoute);

app.use((_req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    message: "Not Found",
  });
});

app.use(
  (
    err: Error & { status?: number },
    _req: Request,
    res: Response,
    _next: NextFunction
  ) => {
    console.error(err.stack);
    const status = err.status || 500;
    const message =
      status >= 500 && !isDev
        ? "Internal Server Error"
        : err.message || "Internal Server Error";

    res.status(status).json({
      success: false,
      message,
    });
  }
);

const PORT = process.env.PORT || 3000;

const server = app.listen(PORT, () => {
  console.log("server listening 🚀🚀🚀 PORT:", PORT, "\n");
  console.log(`http://localhost:${PORT}`);
});

function shutdown(signal: string) {
  console.log(`Received ${signal}, closing server...`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
