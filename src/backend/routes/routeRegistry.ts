import type { Request, Response } from "express";
import { Router } from "express";
import { routePathToSlug } from "../libs/routeUtils.js";

export const frontendRouter: Router = Router();
const registeredRoutes = new Set<string>();

/**
 * Registers a GET handler for a file-based frontend route on the shared Express router.
 */
export function registerPageRoute(routePath: string): void {
  if (registeredRoutes.has(routePath)) return;

  const routeSlug = routePathToSlug(routePath);
  const viewName = `${routeSlug}/index`;

  frontendRouter.route(routePath).get((_req: Request, res: Response) => {
    res.render(viewName, {
      fileName: routeSlug,
      routeSlug,
      routePath,
    });
  });

  registeredRoutes.add(routePath);
}

export function isRouteRegistered(routePath: string): boolean {
  return registeredRoutes.has(routePath);
}
