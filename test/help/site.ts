// A test page, built by Vite with the real modules of the app, and served the way the real server serves the app:
// it writes the build number into the page and the hash of every file into the service worker.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import vue from "@vitejs/plugin-vue";
import { build } from "vite";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const TYPES: Record<string, string> = {
  html: "text/html", js: "text/javascript", css: "text/css", png: "image/png", woff2: "font/woff2", webmanifest: "application/manifest+json",
};
const FILTER_PAGE = "<!doctype html><title>Blocked</title><h1>This page is blocked by the network filter</h1>";

export class Site {
  private built: Map<string, Uint8Array>;
  private files = new Map<string, Uint8Array>();
  private worker = "";
  build = "";
  down = false;
  /** Names of files a network filter answers with a page of its own. */
  blocked = new Set<string>();
  /** Files that take long, by name: they come when the promise resolves. */
  slow = new Map<string, Promise<void>>();

  constructor(built: Map<string, Uint8Array>) {
    this.built = built;
    this.release("1");
  }

  /** A new version of the app. The mark stands in the page, so a test can see which one runs. Its script has a new name, as after every change. */
  release(mark: string): void {
    const script = [...this.built.keys()].find(name => name.endsWith(".js"))!, renamed = script.replace(".js", "-" + mark + ".js");
    this.files = new Map([...this.built].map(([name, bytes]) => [name === script ? renamed : name, bytes]));
    const plain = new TextDecoder().decode(this.built.get("/index.html")).replace(script, renamed);
    const page = plain.replace("</head>", '<meta name="release" content="' + mark + '"></head>');
    this.build = createHash("sha256").update(page).digest("hex").slice(0, 12);
    this.files.set("/index.html", Buffer.from(page.replace('name="build" content="dev"', 'name="build" content="' + this.build + '"')));
    const list = [...this.files].map(([name, bytes]) => [name, "sha256-" + createHash("sha256").update(bytes).digest("base64")]);
    const line = "const BUILD = " + JSON.stringify(this.build) + ", FILES = " + JSON.stringify(list) + ";\n";
    this.worker = line + readFileSync(at("../../public/sw.js"), "utf8");
  }

  names(): string[] {
    return [...this.files.keys()];
  }

  async answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (this.down) return void req.socket.destroy();
    const path = new URL(req.url!, "http://x").pathname, name = /\.\w+$/.test(path) ? path : "/index.html";
    const file = name === "/sw.js" ? this.worker : this.files.get(name);
    await this.slow.get(name);
    if (this.blocked.has(name)) return void res.writeHead(200, { "content-type": "text/html" }).end(FILTER_PAGE);
    if (file === undefined) return void res.writeHead(404, { "content-type": "application/json" }).end('{"error":"Not here"}');
    const cache = name.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
    res.writeHead(200, { "content-type": TYPES[name.split(".").at(-1)!] ?? "application/octet-stream", "cache-control": cache }).end(file);
  }
}

/**
 * Builds the page in one of the folders here, with the settings of the app. It does so in memory, so tests that run at the same time
 * do not get into each other's way. Vue warns about mistakes only in a build for development, and that one has no service worker.
 */
export async function buildSite(folder: "phone/page" | "widgets/page", kind: "production" | "development" = "production"): Promise<Site> {
  process.env.NODE_ENV = kind;
  const result = await build({
    root: at(folder), configFile: false, logLevel: "error", publicDir: false, plugins: [vue()],
    build: {
      write: false, target: "es2023", modulePreload: false, assetsInlineLimit: 0, minify: false, cssMinify: true,
      rolldownOptions: { output: { codeSplitting: false } },
    },
  });
  const files = new Map<string, Uint8Array>();
  for (const { output } of [result].flat() as { output: { fileName: string; code?: string; source?: string | Uint8Array }[] }[])
    for (const file of output) files.set("/" + file.fileName, Buffer.from(file.code ?? file.source ?? ""));
  const shared = at("../../public/");
  files.set("/manifest.webmanifest", readFileSync(shared + "manifest.webmanifest"));
  for (const icon of readdirSync(shared + "icons")) files.set("/icons/" + icon, readFileSync(shared + "icons/" + icon));
  return new Site(files);
}
