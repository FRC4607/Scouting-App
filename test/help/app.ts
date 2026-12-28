// The server without a network: a fresh database, a folder for photos, and phones and admins that send requests straight to the routes.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import type { Hono } from "hono";
import type { Design, DesignFile, Held, Publish, Receipt, SendFix } from "../../src/shared/api.ts";
import { itemsOf, startAnswers } from "../../src/shared/form.ts";
import { hashOf, uuid } from "../../src/shared/text.ts";
import type { Answer, FixField, FormDoc, Item, Report, Version } from "../../src/shared/types.ts";
import { liveDesigns } from "../../src/server/db/designs.ts";
import type { Db } from "../../src/server/db/open.ts";
import { makeInvite } from "../../src/server/db/people.ts";
import { tryPublish } from "../../src/server/db/publish.ts";
import { setting } from "../../src/server/db/settings.ts";
import { prepareTools, updateViews } from "../../src/server/db/views.ts";
import { makePhotoFolder, roomIn } from "../../src/server/files.ts";
import { readPublish } from "../../src/server/read.ts";
import { routes } from "../../src/server/routes.ts";
import { sealOf } from "../../src/server/signin.ts";
import { firstStart } from "../../src/server/start.ts";

const folders: string[] = [];
export function tempFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "scouting-"));
  folders.push(folder);
  return folder;
}
after(() => folders.forEach(folder => rmSync(folder, { recursive: true, force: true })));

interface Answered<T = any> {
  status: number;
  body: T;
  headers: Headers;
}

/** A browser on a phone or a laptop. */
export class Phone {
  cookie = "";
  installation = uuid();
  app: Hono;
  db?: Db; // for attempt() below
  constructor(app: Hono, db?: Db) {
    this.app = app;
    this.db = db;
  }
  async raw(method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}): Promise<Response> {
    return this.app.request(path, { method, body, headers: { ...(this.cookie && { cookie: this.cookie }), ...headers } });
  }
  async call<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answered<T>> {
    const answer = await this.raw(
      method, path, body === undefined ? undefined : JSON.stringify(body), { "content-type": "application/json", ...headers },
    );
    const cookie = answer.headers.get("set-cookie");
    if (cookie) this.cookie = cookie.split(";")[0]!;
    const text = await answer.text();
    return { status: answer.status, body: text ? JSON.parse(text) : null, headers: answer.headers };
  }
  async send(report: Report, hash?: string): Promise<Answered<Receipt>> {
    return this.call("PUT", "/api/reports/" + report.id, { report, hash: hash ?? (await hashOf(report)), clock: new Date().toISOString() });
  }
}

export interface TestApp {
  db: Db;
  app: Hono;
  data: string;
  phone(name?: string): Promise<Phone>;
  admin(name?: string): Promise<Phone>;
  design(slug: string): Promise<Design>;
  /** A report as a phone would make it: everything asked, nothing tapped. columns sets answers by the names of their columns. */
  report(columns?: Record<string, Answer>, more?: Partial<Report>, slug?: string): Promise<Report>;
}

export async function makeApp(
  db: Db,
  tba = { base: "http://127.0.0.1:1", key: null as string | null },
  room?: () => Promise<number>,
  statbotics = { base: "http://127.0.0.1:1" },
): Promise<TestApp> {
  await prepareTools(db);
  await firstStart(db);
  await updateViews(db);
  const data = tempFolder();
  makePhotoFolder(data);
  const app = routes({
    db, data, tba, statbotics, publicUrl: "https://scouting.test", build: "build1", version: "1.0.0",
    room: room ?? (() => roomIn(data)), published: () => {}, eventLoaded: () => {},
  });
  const design = async (slug: string) => (await liveDesigns(db)).find(d => d.slug === slug)!;
  return {
    db, app, data, design,
    async phone(name = "Avery") {
      const phone = new Phone(app, db);
      const { status } = await phone.call("POST", "/api/join", {
        code: await setting(db, "teamCode"), name, installation: phone.installation, sameName: true,
      });
      if (status !== 200) throw new Error("Joining gave " + status);
      return phone;
    },
    async admin(name = "Sam") {
      const phone = new Phone(app, db);
      const { status } = await phone.call("POST", "/api/admin/open", {
        invite: await makeInvite(db, name), name, installation: phone.installation,
      });
      if (status !== 200) throw new Error("Opening the link gave " + status);
      return phone;
    },
    async report(columns = {}, more = {}, slug = "match") {
      const { live } = await design(slug), doc = live.doc as FormDoc, answers = startAnswers(doc), now = new Date().toISOString();
      for (const [column, answer] of Object.entries(columns)) answers[itemByColumn(doc, column).id] = answer;
      return {
        id: uuid(), form: live.design, version: live.id, revision: 1, event: "practice", match: "qm1", team: "9971", seat: "red1",
        scout: "Avery", outcome: "played", answers, untapped: [], startedAt: now, savedAt: now, ...more,
      };
    },
  };
}

/** A published version as phones get it, with the seal of this server. */
export const sealed = async (db: Db, version: Version): Promise<Version> =>
  ({ ...version, seal: sealOf((await setting(db, "sealKey"))!, version) });

/** A report as it lies in the database. */
export const rowOf = async (db: Db, id: string) => (await db.query("select * from app.reports where id = $1", [id]))[0]!;

/** An admin corrects something in a report. */
export function fix(boss: Phone, report: Report, field: FixField, value: Answer, was: Answer, more: Partial<SendFix> = {}) {
  const id = more.id ?? uuid();
  return boss.call("PUT", "/api/admin/fixes/" + id, { id, report: report.id, field, value, was, reason: "Saw the video", ...more });
}

export function itemByColumn(doc: FormDoc, column: string): Item {
  const item = itemsOf(doc).find(i => i.column === column);
  if (!item) throw new Error("No question has the column " + column);
  return item;
}

export async function held(report: Report): Promise<Held> {
  const { id, revision, form, version, event, match, team, seat } = report;
  return { id, revision, hash: await hashOf(report), form, version, event, match, team, seat };
}

/** The smallest thing that passes for a JPEG, with some bytes of its own. */
export function jpeg(size = 2000): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(randomBytes(size));
  bytes.set([0xff, 0xd8, 0xff]);
  return bytes;
}

/* ---------- what an admin does with a form ---------- */

export const counter = (id: string, label: string, more: Partial<Item> = {}): Item =>
  ({ id, type: "counter", label, width: "full", set: {}, ...more });

/** Loads a design, lets work change it, and gives what an admin would send. */
export async function wish(boss: Phone, slug: string, work: (doc: any) => void, more: Partial<Publish> = {}): Promise<Publish> {
  const { base, doc } = (await boss.call<DesignFile>("GET", "/api/admin/designs/" + slug)).body;
  work(doc);
  return { doc, base, same: [], note: "", ...more };
}
/** What a publish would do. */
export const attempt = ({ db }: Phone, slug: string, what: unknown) => tryPublish(db!, slug, readPublish(what as Record<string, unknown>));
export const publish = (boss: Phone, slug: string, what: unknown) =>
  boss.call<Version & { error?: string }>("POST", "/api/admin/designs/" + slug + "/publish", what);

/** All of it at once. New words still mean the same. */
export async function change(boss: Phone, slug: string, work: (doc: any) => void): Promise<Version> {
  const next = await wish(boss, slug, work), { asks } = await attempt(boss, slug, next);
  const { status, body } = await publish(boss, slug, { ...next, same: asks });
  assert.equal(status, 200, JSON.stringify(body));
  return body;
}
