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
const frontendDir = path.resolve(__dirname, "..", "frontend");
const routesDir = path.join(frontendDir, "routes");
const partialsDir = path.join(frontendDir, "partials");

app.set("views", [routesDir, partialsDir]);
app.set("view engine", "ejs");

app.use(
  "/static",
  express.static(
    path.join(frontendDir, "static")
    // Uncomment this for caching in production
    // {
    //   maxAge: '1y',
    //   immutable: true
    // }
  )
);

app.use("/assets", express.static(path.join(frontendDir, "assets")));

const routesStatic = express.static(routesDir);
app.use("/routes", (req: Request, res: Response, next: NextFunction) => {
  const normalized = path.posix.normalize(req.path);
  const isRouteAsset = /(^|\/)assets(\/|$)/.test(normalized);
  const isDevScript =
    process.env.NODE_ENV !== "production" && normalized.endsWith(".js");

  if (!isRouteAsset && !isDevScript) {
    return next();
  }
  return routesStatic(req, res, next);
});

app.use(express.json());
app.use(frontendRoute);

app.use(
  (
    err: Error & { status?: number },
    _req: Request,
    res: Response,
    _next: NextFunction
  ) => {
    console.error(err.stack);

    res.status(err.status || 500).json({
      success: false,
      message: err.message || "Internal Server Error",
    });
  }
);

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log("server listening 🚀🚀🚀 PORT:", PORT, "\n");
  console.log(`http://localhost:${PORT}`);
});
