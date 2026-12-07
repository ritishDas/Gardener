import type { Request, Response } from "express";
import fsp from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { z } from "zod";
import {
  assertContainedPath,
  normalizeRoutePath,
  routePathToDir,
  routePathToSlug,
} from "../../libs/routeUtils.js";
import { registerPageRoute } from "../../routes/routeRegistry.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const frontendDir = path.resolve(__dirname, "..", "..", "..", "frontend");
const routesDir = path.join(frontendDir, "routes");
const templateDir = path.join(frontendDir, "template");

const addPageSchema = z.object({
  page: z.string().trim().min(1, "Page route is required"),
});

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fsp.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves the most specific template for a route slug by walking up its segments,
 * falling back to `template/template.ejs`.
 */
async function findTemplate(routeSlug: string): Promise<string> {
  const segments = routeSlug.split("/").filter(Boolean);

  for (let len = segments.length; len > 0; len--) {
    const candidate = assertContainedPath(
      templateDir,
      path.join(templateDir, `${segments.slice(0, len).join("/")}.ejs`)
    );
    if (await fileExists(candidate)) {
      return candidate;
    }
  }

  const defaultTemplate = path.join(templateDir, "template.ejs");
  if (await fileExists(defaultTemplate)) {
    return defaultTemplate;
  }

  throw new Error("No template found in frontend/template/");
}

/**
 * Injects the route-specific module script right after global.js (or before </body>).
 */
function injectPageScript(html: string, routeSlug: string): string {
  const scriptTag = `<script type='module' src='/routes/${routeSlug}/index.js'></script>`;
  const lines = html.split("\n");

  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.includes("/static/global.js")) {
      const indentMatch = lines[i]!.match(/^(\s*)/);
      const indent = indentMatch ? indentMatch[1] : "";
      lines.splice(i + 1, 0, `${indent}${scriptTag}`);
      return lines.join("\n");
    }
  }

  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i]!.includes("</body>")) {
      lines.splice(i, 0, `  ${scriptTag}`);
      return lines.join("\n");
    }
  }

  return `${html}\n${scriptTag}\n`;
}

export async function addPage(req: Request, res: Response) {
  try {
    const parsed = addPageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        msg: parsed.error.issues[0]?.message || "Invalid request payload",
      });
    }

    const routePath = normalizeRoutePath(parsed.data.page);
    const routeSlug = routePathToSlug(routePath);
    const routeDir = routePathToDir(routesDir, routePath);

    const ejsPath = path.join(routeDir, "index.ejs");
    const jsPath = path.join(routeDir, "index.js");

    if (await fileExists(ejsPath)) {
      return res.status(409).json({
        success: false,
        msg: `Route "${routePath}" already exists.`,
      });
    }

    const templatePath = await findTemplate(routeSlug);
    const templateContent = await fsp.readFile(templatePath, "utf8");
    const pageHtml = injectPageScript(templateContent, routeSlug);

    await fsp.mkdir(routeDir, { recursive: true });
    await fsp.writeFile(ejsPath, pageHtml, "utf8");

    const jsContent =
      'import { gardener, fetchElement, replaceElement, appendElement } from "/static/gardener.js";\n' +
      'import { log, parser, addEl, State } from "/static/gardenerDev.js";\n';
    await fsp.writeFile(jsPath, jsContent, "utf8");

    registerPageRoute(routePath);

    return res.json({ success: true, routePath, routeSlug });
  } catch (err) {
    const error = err as Error;
    return res.status(400).json({ success: false, msg: error.message });
  }
}
