// The server's addresses, put together: rules that hold for all of them, and then one file for each group.
// What goes in and out is described in src/shared/api.ts.
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { compress } from "hono/compress";
import type { Me } from "../shared/api.ts";
import { clean, isObject } from "../shared/text.ts";
import { adminRoutes } from "./admin.ts";
import { isReachable, type Db } from "./db/open.ts";
import { signedIn } from "./db/people.ts";
import { canStore } from "./db/settings.ts";
import { isRefusal, logProblem, refuse, refuseUnreadable } from "./errors.ts";
import { phoneRoutes } from "./phones.ts";
import { tooDeep } from "./read.ts";
import { comesFromOutside, readCookie, slowDown } from "./signin.ts";
import type { Statbotics } from "./statbotics.ts";
import { tableRoutes } from "./tables.ts";
import type { Tba } from "./tba.ts";

export interface Deps {
  db: Db;
  publicUrl: string;
  data: string; // folder of the photos
  tba: Tba;
  statbotics?: Statbotics;
  build: string; // of the app this server hands out
  version: string; // of the release
  /** Free bytes for photos and uploads, see roomIn(). */
  room(): Promise<number | null>;
  /** Brings the tables for outside tools up to date. Nobody waits for it. */
  published(): void;
  /** Refreshes TBA COPR/OPR/prior and Statbotics EPA for a newly loaded event in the background. Nobody waits for it. */
  eventLoaded?(key: string): void;
}

/** What every group of addresses needs: who is asking, and what was sent. Each address checks the role itself. */
export interface Ask {
  joined(c: Context): Promise<Me>;
  admin(c: Context): Promise<Me>;
  json(c: Context): Promise<Record<string, unknown>>;
  tries: ReturnType<typeof slowDown>; // of codes and links, by everybody together
}

const MB = 1024 * 1024;
const nothing = () => refuse(404, "The server has nothing at this address.");

export function routes(deps: Deps): Hono {
  const app = new Hono(), ask = askWith(deps.db);
  app.onError(answerTrouble);
  app.use(compress());
  app.use(async (c, next) => {
    if (c.req.url.includes("%00")) nothing(); // a zero character: PostgreSQL would answer with an error instead of finding nothing
    const isWriting = !["GET", "HEAD"].includes(c.req.method);
    if (isWriting && comesFromOutside(c, deps.publicUrl)) refuse(403, "This request came from another web page.");
    await next();
    c.header("x-content-type-options", "nosniff");
    if (!c.res.headers.has("cache-control")) c.header("cache-control", "no-store");
  });
  const upTo = (maxSize: number) => bodyLimit({ maxSize, onError: () => refuse(413, "This is too large for the server.") });
  const forPhotos = upTo(10 * MB), forAll = upTo(2 * MB);
  app.use("/api/*", (c, next) => (c.req.path.startsWith("/api/photos/") ? forPhotos : forAll)(c, next));

  let last = 0, can: Promise<boolean>; // anybody may ask, so it stores something every ten seconds at most
  const canStoreNow = () => {
    if (Date.now() - last > 10_000) [last, can] = [Date.now(), canStore(deps.db)];
    return can;
  };
  app.get("/health", async c => {
    const database = await isReachable(deps.db), ok = database && (await canStoreNow());
    return c.json({ ok, version: deps.version, build: deps.build, database }, ok ? 200 : 503);
  });
  phoneRoutes(app, deps, ask);
  tableRoutes(app, deps, ask);
  adminRoutes(app, deps, ask);

  app.all("/api/*", nothing); // before the pages, which answer every other address
  app.all("/export/*", nothing);
  app.notFound(nothing);
  return app;
}

function askWith(db: Db): Ask {
  const joined = async (c: Context) => {
    const cookie = readCookie(c), who = cookie && (await signedIn(db, ...cookie));
    return who ?? refuse(401, "Join with the team code first.");
  };
  return {
    joined,
    async admin(c) {
      await c.req.text(); // all of it has to be here first, because lent rights can end while it is still on its way
      const who = await joined(c);
      return who.admin ? who : refuse(403, "Only an admin can do this.");
    },
    async json(c) {
      const body: unknown = await c.req.json().catch(() => null);
      if (isObject(body) && !tooDeep(body)) return clean(body);
      return refuseUnreadable();
    },
    tries: slowDown(),
  };
}

/** Whatever happened, the answer is one sentence. The reason stays in the log. */
function answerTrouble(e: Error, c: Context): Response {
  if (isRefusal(e)) return c.json({ error: e.message }, e.status as 400);
  if (c.req.raw.signal.aborted) return c.json({ error: "The connection was lost." }, 400); // nobody is there to read it
  const path = new URL(c.req.url).pathname; // as it was sent, so nobody can put lines of their own into the log
  logProblem(c.req.method + " " + path.replace(/[^/]{30,}/g, "..."), e);
  return c.json({ error: "The server had a problem. Nothing on your phone is lost. Try again in a minute." }, 500);
}
