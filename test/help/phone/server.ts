// A small stand-in for the real server, for the tests of the phone. It follows src/shared/api.ts and can misbehave on command.
import { createHash, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Bundle, Design, HandBack, Hello, HelloReply, Join, Me, Receipt, SendReport } from "../../../src/shared/api.ts";
import { hashOf, newId } from "../../../src/shared/text.ts";
import { needs } from "../../../src/shared/form.ts";
import type { Doc, EventInfo, Report, Version } from "../../../src/shared/types.ts";
import type { Site } from "../site.ts";
import { eventNow, matchForm, pitForm } from "./forms.ts";

/** What can go wrong with one call. */
export type Trick =
  | "cut" // the connection breaks before the server sees anything
  | "lose" // the server does its work, but the reply never arrives
  | "hold" // the reply waits until release()
  | "html" // a Wi-Fi sign-in page answers, with status 200
  | "html 401" | "html 413" | "html 502" // somebody in front of the server answers
  | "nonsense" // JSON with status 200 that has nothing to do with the question, and nothing was stored
  | "wrong id" | "wrong revision" | "wrong hash" // a receipt for something else
  | 400 | 401 | 413 | 500;

interface Call {
  method: string;
  path: string;
}

interface Answered {
  status: number;
  reply: object | Uint8Array;
  cookie?: string;
}
interface StoredPhoto {
  report: string;
  question: string;
  sha256: string;
  bytes: Uint8Array;
}

/** A backup must not change when the server goes on. */
const copies = <T extends Record<string, Map<string, unknown>>>(maps: T): T =>
  Object.fromEntries(Object.entries(maps).map(([name, map]) => [name, new Map(map)])) as T;

/** Everything one server knows. Every host name has a world of its own, so many tests can share a port. */
export class World {
  store: string = randomUUID();
  code = "DEMO-DEMO";
  event: EventInfo | null = eventNow();
  designs: Design[] = [];
  versions = new Map<string, Version>();
  devices = new Map<string, { installation: string; name: string }>(); // by cookie
  reports = new Map<string, { report: Report; hash: string; installation: string }>();
  photos = new Map<string, StoredPhoto>();
  aside: { id: string; hash: string }[] = [];
  backedUpAt: string | null = null;
  ahead = 0; // ms the clock of this server is ahead

  /* misbehaving */
  trick: (call: { method: string; path: string }) => Trick | null = () => null;
  private held: (() => void)[] = [];

  /* what the tests look at */
  calls: Call[] = [];
  mostAtOnce = 0; // uploads that ran at the same time
  strangers: string[] = []; // reports that came before their version
  hellos: Hello[] = [];
  had = new Set<string>(); // "id revision" of every report and the id of every photo this server has ever stored
  private running = 0;

  async publish(slug: string, doc: Doc): Promise<Version> {
    const old = this.designs.find(d => d.slug === slug), design = old?.id ?? newId("d");
    const version: Version = {
      id: newId("v"), design, number: (old?.live.number ?? 0) + 1, doc, hash: await hashOf(doc),
      needs: doc.kind === "form" ? needs(doc) : [], note: "", by: "Sam", at: new Date().toISOString(),
    };
    this.versions.set(version.id, version);
    const live: Design = { id: design, slug, kind: doc.kind, position: old?.position ?? this.designs.length, live: version, asked: [] };
    this.designs = [...this.designs.filter(d => d.slug !== slug), live].sort((a, b) => a.position - b.position);
    return version;
  }

  /** What a backup would hold. */
  backup() {
    const { designs, event, code, versions, devices, reports, photos } = this;
    return { designs, event, code, ...copies({ versions, devices, reports, photos }) };
  }
  restore({ designs, event, code, ...maps }: ReturnType<World["backup"]>): void {
    Object.assign(this, { designs, event, code, store: randomUUID() }, copies(maps));
  }

  /** Lets go of every reply that is held back. */
  release(): void {
    for (const go of this.held.splice(0)) go();
  }
  holding(): number {
    return this.held.length;
  }

  bundle(who: { installation: string; name: string }): Bundle {
    const me: Me = { device: "device", admin: false, adminUntil: null, ...who };
    const { store, designs, event, backedUpAt } = this, inside = { store, designs, away: [], event, seats: {}, reported: {}, me, backedUpAt };
    return { ...inside, tag: createHash("sha256").update(JSON.stringify(inside)).digest("hex").slice(0, 20) };
  }

  async answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method!, path = new URL(req.url!, "http://x").pathname, trick = this.trick({ method, path });
    this.calls.push({ method, path });
    if (trick === "cut") return void req.socket.destroy();
    if (method === "PUT") {
      this.mostAtOnce = Math.max(this.mostAtOnce, ++this.running);
      res.on("close", () => { this.running--; });
    }
    const body = await bytesOf(req);
    if (typeof trick === "string" && trick.startsWith("html")) return send(res, Number(trick.slice(5)) || 200, SIGN_IN_PAGE);
    if (trick === "nonsense") return send(res, 200, { status: "fine" });
    if (typeof trick === "number") return send(res, trick, { error: "This is a test of error " + trick + "." });
    const { status, reply, cookie } = await this.handle(method, path, req, body);
    if (trick === "lose") return void req.socket.destroy();
    if (trick === "hold") await new Promise<void>(go => this.held.push(go));
    if (trick === "wrong id") Object.assign(reply, { id: randomUUID() });
    if (trick === "wrong revision") Object.assign(reply, { revision: 1000 });
    if (trick === "wrong hash") Object.assign(reply, { hash: "0".repeat(64), sha256: "0".repeat(64) });
    res.setHeader("date", new Date(Date.now() + this.ahead).toUTCString());
    if (cookie) res.setHeader("set-cookie", "device=" + cookie + "; HttpOnly; SameSite=Lax; Path=/; Max-Age=34560000");
    send(res, status, reply);
  }

  private async handle(method: string, path: string, req: IncomingMessage, body: Uint8Array): Promise<Answered> {
    const say = (status: number, error: string) => ({ status, reply: { error } }), [, , what, id = ""] = path.split("/");
    const json = <T>() => JSON.parse(new TextDecoder().decode(body)) as T;
    if (path === "/api/join") {
      const { code, name, installation } = json<Join>();
      const isRight = code.replace("-", "").toUpperCase() === this.code.replace("-", "");
      if (!isRight) return say(403, "That is not the team code. Check it with an admin.");
      const cookie = randomUUID();
      this.devices.set(cookie, { installation, name });
      return { status: 200, reply: { device: "device", name, admin: false, adminUntil: null, installation } satisfies Me, cookie };
    }
    const who = this.devices.get(/device=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1] ?? "");
    if (!who) return say(401, "Join with the team code first.");
    if (path === "/api/bundle") return { status: 200, reply: this.bundle(who) };
    if (path === "/api/hello") return { status: 200, reply: await this.hello(json<Hello>(), who) };
    if (what === "reports" && method === "PUT") {
      return { status: 200, reply: await this.keepReport(id, json<SendReport>(), who.installation) };
    }
    if (what === "versions" && method === "PUT") {
      const { version } = json<HandBack>();
      this.versions.set(version.id, version);
      return { status: 200, reply: { id: version.id, hash: version.hash } };
    }
    if (what === "photos" && method === "PUT") {
      const said = (name: string) => String(req.headers[name] ?? ""), sha256 = said("x-sha256");
      if (createHash("sha256").update(body).digest("hex") !== sha256) return say(400, "The photo was damaged on the way.");
      this.photos.set(id, { report: said("x-report"), question: said("x-question"), sha256, bytes: body });
      this.had.add(id);
      return { status: 200, reply: { id, sha256 } };
    }
    if (what === "photos") {
      const photo = this.photos.get(id);
      return photo ? { status: 200, reply: photo.bytes } : say(404, "This photo is not on the server.");
    }
    return say(404, "The server has nothing at this address.");
  }

  private async hello(hello: Hello, who: { installation: string; name: string }): Promise<HelloReply> {
    this.hellos.push(hello);
    who.name = hello.name;
    const hasReport = ({ id, revision, hash }: Hello["reports"][number]) => {
      const here = this.reports.get(id);
      return (here && (here.report.revision > revision || here.hash === hash)) || this.aside.some(a => a.id === id && a.hash === hash);
    };
    const { store, tag } = this.bundle(who);
    return { store, tag, lacks: {
      reports: hello.reports.filter(r => !hasReport(r)).map(r => r.id),
      photos: hello.photos.filter(p => this.photos.get(p.id)?.sha256 !== p.sha256).map(p => p.id),
      versions: hello.versions.filter(v => !this.versions.has(v)),
    } };
  }

  private async keepReport(id: string, { report, hash }: SendReport, installation: string): Promise<Receipt> {
    const here = this.reports.get(id), receipt = { id, revision: report.revision, hash };
    if (!this.versions.has(report.version)) this.strangers.push(id);
    let why = "";
    if ((await hashOf(report)) !== hash) why = "This report changed on the way.";
    else if (here && here.installation !== installation) why = "Another phone made this report.";
    if (why) {
      this.aside.push({ id, hash });
      return { ...receipt, aside: why };
    }
    if (here && here.report.revision > report.revision) return { id, revision: here.report.revision, hash: here.hash };
    this.reports.set(id, { report, hash, installation });
    this.had.add(id + " " + report.revision);
    return receipt;
  }
}

const SIGN_IN_PAGE = "<!doctype html><title>Wi-Fi</title><h1>Sign in to use the Wi-Fi</h1>";

function send(res: ServerResponse, status: number, reply: object | Uint8Array | string): void {
  const type = typeof reply === "string" ? "text/html" : reply instanceof Uint8Array ? "image/jpeg" : "application/json";
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(typeof reply === "string" || reply instanceof Uint8Array ? reply : JSON.stringify(reply));
}

async function bytesOf(req: IncomingMessage): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  try {
    for await (const part of req) parts.push(part as Uint8Array);
  } catch {
    // The phone was switched off in the middle of sending.
  }
  return new Uint8Array(Buffer.concat(parts));
}

export interface StandIn {
  world(name?: string): Promise<World>; // "a" lives at http://a.localhost:PORT
  address(name?: string): string;
  close(): Promise<void>;
}

/** Starts it, best through withPort. Pages and scripts come from the site, everything under /api from the world of the host name. */
export async function standIn(port: number, site: Site): Promise<StandIn> {
  const worlds = new Map<string, World>();
  const server = createServer((req, res) => {
    const name = (req.headers.host ?? "").split(":")[0]!.replace(/\.?localhost$/, "");
    if (!req.url!.startsWith("/api/")) return site.answer(req, res);
    const world = worlds.get(name);
    if (!world) return send(res, 500, { error: "This test made no world for " + name });
    world.answer(req, res).catch(e => { console.error(e); req.socket.destroy(); });
  });
  await new Promise<void>((ok, no) => { server.once("error", no).listen(port, "127.0.0.1", ok); });
  return {
    async world(name = "") {
      const world = new World();
      await world.publish("match", matchForm);
      await world.publish("pit", pitForm);
      worlds.set(name, world);
      return world;
    },
    address: (name = "") => "http://" + (name ? name + "." : "") + "localhost:" + (server.address() as AddressInfo).port,
    close: () => new Promise(ok => { server.close(() => ok()); server.closeAllConnections(); }),
  };
}
