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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const frontendDir = path.resolve(__dirname, "..", "..", "..", "frontend");
const routesDir = path.join(frontendDir, "routes");
const templateDir = path.join(frontendDir, "template");

const saveTemplateSchema = z.object({
  path: z.string().trim().min(1, "Route path is required"),
});

export async function saveTemplate(req: Request, res: Response) {
  try {
    const parsed = saveTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: parsed.error.issues[0]?.message || "Invalid route path",
      });
    }

    const raw = parsed.data.path === "index" ? "/" : parsed.data.path;
    const routePath = normalizeRoutePath(raw);
    const routeSlug = routePathToSlug(routePath);
    const routeDir = routePathToDir(routesDir, routePath);
    const sourceFile = path.join(routeDir, "index.ejs");

    const sourceFileContent = await fsp.readFile(sourceFile, "utf-8");
    const targetFileContent = removeScriptLine(
      sourceFileContent,
      `/routes/${routeSlug}/index.js`
    );

    const templateRelPath =
      routePath === "/" ? "template.ejs" : `${routeSlug}.ejs`;
    const targetTemplatePath = assertContainedPath(
      templateDir,
      path.join(templateDir, templateRelPath)
    );

    await fsp.mkdir(path.dirname(targetTemplatePath), { recursive: true });
    await fsp.writeFile(targetTemplatePath, targetFileContent, "utf-8");

    return res.json({ message: "Template Saved Successfully" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Something went wrong" });
  }
}

function removeScriptLine(content: string, searchPattern: string): string {
  const lines = content.split("\n");

  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i]!.includes(searchPattern)) {
      lines.splice(i, 1);
      return lines.join("\n");
    }
  }

  console.warn(`Pattern not found: ${searchPattern}`);
  return content;
}
