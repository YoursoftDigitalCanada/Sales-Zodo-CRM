import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { publicFileForPath } from "./public-routes.mjs";

const dist = fileURLToPath(new URL("./dist/", import.meta.url));
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".xml": "application/xml", ".txt": "text/plain" };

export function zodoPublicSite() {
  const middleware = async (request, response, next) => {
    const pathname = new URL(request.url || "/", "http://localhost").pathname;
    const relative = publicFileForPath(pathname);
    if (!relative) return next();
    const file = path.join(dist, relative);
    try {
      if (!(await stat(file)).isFile()) throw new Error("Not a file");
      response.setHeader("Content-Type", types[path.extname(file)] || "application/octet-stream");
      response.setHeader("Cache-Control", "no-cache");
      if (request.method === "HEAD") return response.end();
      createReadStream(file).pipe(response);
    } catch {
      response.statusCode = 404;
      response.end("Page not found");
    }
  };
  return {
    name: "zodo-public-site",
    configureServer(server) { server.middlewares.use(middleware); },
    configurePreviewServer(server) { server.middlewares.use(middleware); },
  };
}
