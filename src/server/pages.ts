// Hands out the app itself: the files that were built, or in development what Vite makes of them while they are being changed.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { RequestListener, Server } from "node:http";
import { extname, join, relative, resolve } from "node:path";
import { getRequestListener } from "@hono/node-server";
import type { Hono } from "hono";
import type { RunnableDevEnvironment } from "vite";
import { logProblem, refuse } from "./errors.ts";
import { hasAlready } from "./read.ts";
import type { Deps, routes } from "./routes.ts";

/* ---------- the built app ---------- */

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

/** The page may load and send only here. So even a text that got into it the wrong way cannot do any harm. */
const ONLY_HERE = [
  "default-src 'self'", "img-src 'self' blob: data:", "style-src 'self' 'unsafe-inline'", "connect-src 'self' blob: data:",
  "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");

interface BuiltFile {
  bytes: Uint8Array<ArrayBuffer>;
  hash: string; // "sha256-...", as browsers write it
}
interface Built {
  build: string; // made from the content of all files, so the same content always gives the same one
  files: Map<string, BuiltFile>; // by address, such as "/assets/index-1a2b.js"
}

function fileOf(content: Uint8Array): BuiltFile {
  return { bytes: new Uint8Array(content), hash: "sha256-" + createHash("sha256").update(content).digest("base64") };
}

/** The address of a file as browsers write it: "/icons/my%20logo.png". */
const addressOf = (name: string) => "/" + encodeURI(name.replaceAll("\\", "/")).replace(/[?#]/g, encodeURIComponent);

const PAGE = "/index.html", WORKER = "/sw.js", MARK = '<meta name="build" content="dev">';

/**
 * Reads everything once, at the start. So what a phone gets always fits the fingerprints in the service worker,
 * also while a new release is being copied over the old one.
 */
export function readBuilt(folder: string): Built {
  const isBuilt = [PAGE, WORKER].every(name => existsSync(join(folder, name)));
  if (!isBuilt) throw new Error("The built app is not there. Run npm run build first.");
  const found = readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile());
  const paths = found.map(entry => join(entry.parentPath, entry.name)).sort();
  const files = new Map(paths.map(path => [addressOf(relative(folder, path)), fileOf(readFileSync(path))]));
  const hashes = () => [...files].map(([name, { hash }]) => [name, hash]);
  const textOf = (name: string) => Buffer.from(files.get(name)!.bytes).toString();

  const build = createHash("sha256").update(JSON.stringify(hashes())).digest("hex").slice(0, 12);
  if (!textOf(PAGE).includes(MARK)) throw new Error("The page of the built app has no place for the build number: " + MARK);
  files.set(PAGE, fileOf(Buffer.from(textOf(PAGE).replace(MARK, MARK.replace("dev", build)))));

  // The service worker stores a file only when it has exactly the hash that stands here.
  // Without that, the page of a network filter once took the place of the whole app for good.
  const list = hashes().filter(([name]) => name !== WORKER && !name!.endsWith(".map"));
  const line = "const BUILD = " + JSON.stringify(build) + ", FILES = " + JSON.stringify(list) + ";\n";
  files.set(WORKER, fileOf(Buffer.from(line + textOf(WORKER))));
  return { build, files };
}

/** What is no file and has no file ending is a page of the app. The service worker in public/sw.js has the same rule. */
export function servePages(app: Hono, { files }: Built, publicUrl = ""): void {
  // A browser that was here once never tries http again.
  const always = publicUrl.startsWith("https:") && { "strict-transport-security": "max-age=31536000" };
  app.get("*", c => {
    const path = new URL(c.req.url).pathname; // as the browser wrote it, see addressOf
    const name = files.has(path) || /\.\w+$/.test(path) ? path : PAGE;
    const file = files.get(name) ?? refuse(404, "The server has no such file.");
    const etag = '"' + file.hash.slice(7, 30) + '"';
    const headers: Record<string, string> = {
      "content-type": TYPES[extname(name)] ?? "application/octet-stream",
      "cache-control": name.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
      etag,
    };
    if (name === PAGE) Object.assign(headers, { "content-security-policy": ONLY_HERE, "referrer-policy": "same-origin" }, always);
    return hasAlready(c, etag) ? c.body(null, 304, headers) : c.body(file.bytes, 200, headers);
  });
}

/* ---------- development ---------- */

/** Vite runs inside this process. It loads the routes too, so a change to the server counts from the next request on, without a restart. */
export async function developmentPages(server: Server, deps: Deps): Promise<{ answer: RequestListener; close(): Promise<void> }> {
  const { createServer } = await import("vite");
  const vite = await createServer({
    root: join(import.meta.dirname, "../.."),
    cacheDir: resolve(deps.data, "vite"), // beside the database, so that two servers with data of their own do not share it
    appType: "spa",
    clearScreen: false,
    // Hot reload uses the same port as everything else. Its usual one, 24678, is blocked on some Windows machines.
    server: { middlewareMode: true, ws: { server } },
    envDir: process.cwd(), // as in config.ts
  });
  let latest: { made: typeof routes; answer: RequestListener } | null = null;

  return {
    async answer(ask, out) {
      if (!/^\/(api|export|health)(\/|\?|$)/.test(ask.url!)) return vite.middlewares(ask, out);
      try {
        const { runner } = vite.environments.ssr as RunnableDevEnvironment; // a new one after every change of .env or vite.config.ts
        const { routes: made } = await runner.import<{ routes: typeof routes }>("/src/server/routes.ts");
        if (latest?.made !== made) latest = { made, answer: getRequestListener(made(deps).fetch) };
        latest.answer(ask, out);
      } catch (e) {
        logProblem("The routes cannot be loaded", e);
        const error = "The code of the server has a mistake. The terminal says where.";
        out.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error }));
      }
    },
    close: () => vite.close(),
  };
}
