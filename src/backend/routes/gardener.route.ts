import path from "path";
import { fileURLToPath } from "url";
import {
  addPage,
  imageOptimiser,
  saveTemplate,
  hotReloadHandler,
} from "../controllers/gardener/index.js";
import { discoverRoutes } from "../libs/routeUtils.js";
import { frontendRouter, registerPageRoute } from "./routeRegistry.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const routesDir = path.resolve(__dirname, "..", "..", "frontend", "routes");

frontendRouter.route("/static/cache/:name").get(imageOptimiser);

if (process.env.NODE_ENV === "development") {
  frontendRouter.route("/addpage").post(addPage);
  frontendRouter.route("/savetemplate").post(saveTemplate);
  frontendRouter.route("/__gardener/hot-reload").get(hotReloadHandler);
}

const initialRoutes = await discoverRoutes(routesDir);
for (const route of initialRoutes) {
  registerPageRoute(route.routePath);
}

export { registerPageRoute };
export default frontendRouter;
