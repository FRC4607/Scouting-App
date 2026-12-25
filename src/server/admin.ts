// The addresses that only admins may use.
import type { Hono } from "hono";
import type { DesignFile, InviteLink, Me, PutAway, Status } from "../shared/api.ts";
import { asideList, asideUpload, lookedAside } from "./db/aside.ts";
import { designFile, designList, putAway } from "./db/designs.ts";
import { activeEvent, eventInfo, eventList, loadedBefore, saveTyped } from "./db/events.ts";
import type { Sql } from "./db/open.ts";
import { devices, inviteLink, openInvite, removeDevice } from "./db/people.ts";
import { publish, tryPublish } from "./db/publish.ts";
import { keepFix } from "./db/reports.ts";
import { saveSetting, setting, writeLog } from "./db/settings.ts";
import { viewProblem } from "./db/views.ts";
import { refuse } from "./errors.ts";
import { isText, readEvent, readFix, readPerson, readPublish, readSeats, typed } from "./read.ts";
import type { Ask, Deps } from "./routes.ts";
import { fingerprint, giveCookie, makeSecret, makeTeamCode, showCode } from "./signin.ts";
import { loadEvent } from "./tba.ts";

export function adminRoutes(app: Hono, { db, publicUrl, tba, published }: Deps, { admin, json, tries }: Ask): void {
  const status = (): Promise<Status> => statusOf(db, tba.key !== null);

  app.post("/api/admin/open", async c => {
    const body = await json(c), { name, installation } = readPerson(body);
    await tries.wait();
    const opened = await openInvite(db, isText(body.invite) ? body.invite : "", installation, name);
    if (!opened) {
      tries.missed();
      return refuse(403, "This link was used before or is older than three days. Ask an admin for a new one.");
    }
    giveCookie(c, opened.cookie, publicUrl);
    return c.json(opened.me satisfies Me);
  });

  app.get("/api/admin/status", async c => {
    await admin(c);
    return c.json(await status());
  });

  /* ---------- the event ---------- */

  app.post("/api/admin/event", async c => {
    const who = await admin(c), { key } = await json(c);
    const event = typed(key, 30, "Type the key of the event, for example 2027ilch.").toLowerCase();
    await loadEvent(db, tba, event);
    await saveSetting(db, "event", event);
    await writeLog(db, who.name, "Loaded the event " + event);
    return c.json(await status());
  });

  app.put("/api/admin/event", async c => {
    const who = await admin(c), event = readEvent(await json(c));
    await saveTyped(db, event);
    await writeLog(db, who.name, "Changed teams and matches of " + event.key + " by hand");
    return c.json(await status());
  });

  /* ---------- settings and people ---------- */

  app.put("/api/admin/settings", async c => {
    const who = await admin(c), { event, seats, teamCode, exportKey } = await json(c);
    if (event !== undefined) {
      if (!isText(event) || !(await eventInfo(db, event))) refuse(404, "The server does not know this event. Load it first.");
      await saveSetting(db, "event", event);
      await writeLog(db, who.name, "Made " + event + " the active event");
    }
    if (seats !== undefined) await saveSetting(db, "seats", readSeats(seats));
    if (teamCode === "new") {
      await saveSetting(db, "teamCode", makeTeamCode());
      await writeLog(db, who.name, "Made a new team code");
    }
    if (exportKey === "off") {
      await saveSetting(db, "exportKey", null);
      await writeLog(db, who.name, "Ended the links to the tables");
    }
    if (exportKey !== "new") return c.json(await status());

    const key = makeSecret();
    await saveSetting(db, "exportKey", fingerprint(key));
    await writeLog(db, who.name, "Made a new key for links to the tables");
    return c.json({ ...(await status()), exportKey: key } satisfies Status);
  });

  app.post("/api/admin/invites", async c => {
    const who = await admin(c), name = typed((await json(c)).name, 40, "Type the name of the person this link is for.");
    const link = await inviteLink(db, publicUrl, name);
    await writeLog(db, who.name, "Made a personal link for " + name);
    return c.json({ link } satisfies InviteLink);
  });

  app.delete("/api/admin/devices/:id", async c => {
    const who = await admin(c), id = c.req.param("id");
    if (id === who.device) refuse(409, "You are using this device right now. Another admin can remove it.");
    const name = (await removeDevice(db, id)) ?? refuse(404, "This device is not on the list any more.");
    await writeLog(db, who.name, "Removed the device of " + name);
    return c.json(await status());
  });

  /* ---------- forms, pages and the look ---------- */

  app.get("/api/admin/designs/:slug", async c => {
    await admin(c);
    const file = await designFile(db, c.req.param("slug"), c.req.query("version"));
    if (!file) return refuse(404, "There is no form, page or look with this name, or it has no such version.");
    return c.json(file satisfies DesignFile);
  });

  app.put("/api/admin/designs/:slug", async c => {
    const who = await admin(c), slug = c.req.param("slug"), { isAway } = (await json(c)) as Partial<PutAway>;
    if (typeof isAway !== "boolean") return refuse(400, "The server could not read this. Reload the page and try again.");
    if (!(await putAway(db, slug, isAway))) refuse(404, "There is no form with this name.");
    await writeLog(db, who.name, isAway ? "Took " + slug + " off the phones" : "Put " + slug + " back on the phones");
    return c.json(await status());
  });

  app.post("/api/admin/designs/:slug/try", async c => {
    await admin(c);
    return c.json(await tryPublish(db, c.req.param("slug"), readPublish(await json(c))));
  });

  app.post("/api/admin/designs/:slug/publish", async c => {
    const who = await admin(c);
    const version = await publish(db, c.req.param("slug"), readPublish(await json(c)), who.name);
    published();
    return c.json(version);
  });

  /* ---------- uploads set aside ---------- */

  app.get("/api/admin/aside/:id", async c => {
    await admin(c);
    const id = c.req.param("id"), upload = /^\d{1,15}$/.test(id) ? await asideUpload(db, Number(id)) : null;
    if (!upload) return refuse(404, "The server has no such upload.");
    const name = 'attachment; filename="upload-' + id + '.json"';
    return c.body(upload, 200, { "content-type": "application/octet-stream", "content-disposition": name });
  });

  app.put("/api/admin/aside", async c => {
    const who = await admin(c), { upTo } = await json(c);
    if (!Number.isSafeInteger(upTo)) refuse(400, "The server could not read this. Reload the page and try again.");
    await lookedAside(db, upTo as number);
    await writeLog(db, who.name, "Has looked at the uploads set aside, up to number " + upTo);
    return c.json(await status());
  });

  /* ---------- corrections ---------- */

  app.put("/api/admin/fixes/:id", async c => {
    const who = await admin(c), fix = readFix(c.req.param("id"), await json(c));
    const kept = (await keepFix(db, { ...fix, by: who.name })) ?? refuse(404, "This report is not on the server.");
    return c.json(kept);
  });
}

/** Everything the Setup screen shows. */
export async function statusOf(db: Sql, hasTbaKey: boolean): Promise<Status> {
  const { at = null, copiedAt = null, problem = null } = (await setting(db, "backup")) ?? {};
  const event = await activeEvent(db), tables = [await setting(db, "toolsProblem"), await viewProblem(db)];
  return {
    teamCode: showCode((await setting(db, "teamCode")) ?? ""),
    event,
    loaded: event !== null && (await loadedBefore(db, event.key)).loaded !== null,
    events: await eventList(db),
    seats: (await setting(db, "seats")) ?? {},
    devices: await devices(db),
    designs: await designList(db),
    aside: await asideList(db),
    backup: (await setting(db, "development")) ? null : { at, copiedAt, problem },
    tables: { problem: tables.filter(Boolean).join(" ") || null },
    tba: hasTbaKey,
    links: (await setting(db, "exportKey")) !== null,
  };
}
