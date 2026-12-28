// The addresses that only admins may use.
import type { Hono } from "hono";
import { LENT_HOURS } from "../shared/api.ts";
import type { ChangeDesign, DesignFile, Draft, InviteLink, Lend, Me, Named, NewDesign, ReportFile, ReportLine, Status } from "../shared/api.ts";
import { asideList, asideUpload, lookedAside } from "./db/aside.ts";
import { designFile, designList, moveUp, putAway } from "./db/designs.ts";
import { addEdits, makeDesign, throwAway } from "./db/drafts.ts";
import { activeEvent, chooseEvent, eventInfo, eventList, lastNews, loadedBefore, saveTyped } from "./db/events.ts";
import type { Sql } from "./db/open.ts";
import { devices, inviteLink, lendRights, openInvite, removeDevice } from "./db/people.ts";
import { publish } from "./db/publish.ts";
import { countOdd, countStrays, keepFix, reportFile, reportList } from "./db/reports.ts";
import { canStore, DEFAULT_TEAM, noteChange, saveSetting, setting, writeLog } from "./db/settings.ts";
import { viewProblem } from "./db/views.ts";
import { refuse, refuseUnreadable } from "./errors.ts";
import { isText, plain, readEdits, readEvent, readFix, readPerson, readPublish, readSeats, sparing, typed } from "./read.ts";
import type { Ask, Deps } from "./routes.ts";
import { fingerprint, giveCookie, makeSecret, makeTeamCode, showCode } from "./signin.ts";
import { loadEvent, refreshAnalysis } from "./tba.ts";

export function adminRoutes(app: Hono, { db, publicUrl, tba, statbotics, room, published, eventLoaded }: Deps, { admin, json, tries }: Ask): void {
  const status = async (): Promise<Status> => statusOf(db, tba.key !== null, await room());
  /** Rights that end after two hours must leave nothing behind: no other admin, no link that goes on working, and nobody without theirs. */
  const forGood = (who: Me) => who.adminUntil && refuse(403, "This device is an admin only for a while. Do this on your own phone or laptop.");

  app.post("/api/admin/open", async c => {
    const body = await json(c), person = readPerson(body);
    await tries.wait();
    const opened = await openInvite(db, isText(body.invite) ? body.invite : "", person, body.sameName === true);
    if (opened === "taken")
      return refuse(409, "Another device has the name " + person.name + " already. If that is you as well, tap the button once more. "
        + "If not, add a letter to your name, such as " + person.name + " M, or nobody can tell your changes from theirs.");
    if (!opened) {
      tries.missed();
      return refuse(403, "This link was used before or is older than three days. Ask an admin for a new one.");
    }
    giveCookie(c, opened.cookie, publicUrl);
    return c.json(opened.me satisfies Me);
  });

  app.get("/api/admin/status", async c => {
    await admin(c);
    return sparing(c, await status());
  });

  /* ---------- the event ---------- */

  app.post("/api/admin/event", async c => {
    const who = await admin(c), { key } = await json(c);
    const event = typed(key, 30, "Type the key of the event, for example 2027ilch.").toLowerCase();
    await loadEvent(db, tba, event);
    await chooseEvent(db, event);
    eventLoaded?.(event);
    await writeLog(db, who.name, "Loaded the event " + event);
    return c.json(await status());
  });

  app.post("/api/admin/analysis", async c => {
    const who = await admin(c), event = await activeEvent(db);
    if (!event) refuse(409, "No event is active.");
    const analysis = await refreshAnalysis(db, tba, statbotics ?? { base: "" }, event.key);
    await writeLog(db, who.name, "Refreshed TBA and Statbotics analysis for " + event.key);
    return c.json({ analysis });
  });

  app.put("/api/admin/event", async c => {
    const who = await admin(c), event = readEvent(await json(c));
    await saveTyped(db, event);
    await writeLog(db, who.name, "Changed teams and matches of " + event.key + " by hand");
    return c.json(await status());
  });

  /* ---------- settings and people ---------- */

  app.put("/api/admin/settings", async c => {
    const who = await admin(c), { event, ourTeam, seats, teamCode, exportKey } = await json(c);
    if (exportKey !== undefined) forGood(who);
    if (event !== undefined) {
      if (!isText(event) || !(await eventInfo(db, event))) refuse(404, "The server does not know this event. Load it first.");
      await chooseEvent(db, event);
      await writeLog(db, who.name, "Made " + event + " the active event");
    }
    if (ourTeam !== undefined) {
      const team = plain(ourTeam).toUpperCase();
      if (team && !/^[0-9A-Z]{1,10}$/.test(team)) refuse(400, "Type a team number, for example 4607.");
      await saveSetting(db, "ourTeam", team || DEFAULT_TEAM);
      await noteChange(db);
      await writeLog(db, who.name, "Set our team number to " + (team || DEFAULT_TEAM));
    }
    if (seats !== undefined) {
      await saveSetting(db, "seats", readSeats(seats));
      await noteChange(db);
      await writeLog(db, who.name, "Changed who watches which robot");
    }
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
    const who = await admin(c);
    forGood(who);
    const name = typed((await json(c)).name, 40, "Type the name of the person this link is for.");
    const link = await inviteLink(db, publicUrl, name);
    await writeLog(db, who.name, "Made a personal link for " + name);
    return c.json({ link } satisfies InviteLink);
  });

  app.put("/api/admin/devices/:id", async c => {
    const who = await admin(c), { lend } = (await json(c)) as Partial<Lend>;
    if (typeof lend !== "boolean") refuseUnreadable();
    forGood(who);
    const name = (await lendRights(db, c.req.param("id"), lend ? LENT_HOURS : 0))
      ?? refuse(404, "This device is not on the list any more, or it is an admin already.");
    await writeLog(db, who.name, lend ? "Made the device of " + name + " an admin for " + LENT_HOURS + " hours"
      : "Took the rights of an admin from the device of " + name);
    return c.json(await status());
  });

  app.delete("/api/admin/devices/:id", async c => {
    const who = await admin(c), id = c.req.param("id");
    if (id === who.device) refuse(409, "You are using this device right now. Another admin can remove it.");
    const device = (await devices(db)).find(one => one.id === id), isScouts = device?.joinedAt && (!device.admin || device.adminUntil);
    if (device && !isScouts) forGood(who);
    const name = (await removeDevice(db, id)) ?? refuse(404, "This device is not on the list any more.");
    await writeLog(db, who.name, "Removed the device of " + name);
    return c.json(await status());
  });

  /* ---------- forms, result screens and the look ---------- */

  app.get("/api/admin/designs/:slug", async c => {
    await admin(c);
    const file = await designFile(db, c.req.param("slug"), c.req.query("version"));
    if (!file) return refuse(404, "There is no form, result screen or look with this name, or it has no such version.");
    return c.json(file satisfies DesignFile);
  });

  app.post("/api/admin/designs", async c => {
    const who = await admin(c), slug = await makeDesign(db, (await json(c)) as unknown as NewDesign, who.name);
    await writeLog(db, who.name, "Began a new form or result screen called " + slug);
    return c.json({ slug } satisfies Named);
  });

  app.delete("/api/admin/designs/:slug", async c => {
    const who = await admin(c), slug = c.req.param("slug");
    if (!(await throwAway(db, slug))) refuse(409, "This was published once, so it can only be taken off the phones.");
    await writeLog(db, who.name, "Threw away " + slug + ", which was never published");
    return c.json(await status());
  });

  app.post("/api/admin/designs/:slug/edits", async c => {
    const who = await admin(c);
    return c.json((await addEdits(db, c.req.param("slug"), readEdits(await json(c)), who.name)) satisfies Draft);
  });

  app.put("/api/admin/designs/:slug", async c => {
    const who = await admin(c), slug = c.req.param("slug"), { isAway, up } = (await json(c)) as ChangeDesign;
    if (typeof isAway !== "boolean" && up !== true) refuseUnreadable();
    const isThere = up ? await moveUp(db, slug) : await putAway(db, slug, isAway!);
    if (!isThere) refuse(404, "There is no form or result screen with this name.");
    await writeLog(db, who.name, up ? "Moved " + slug + " up in its list"
      : isAway ? "Took " + slug + " off the phones" : "Put " + slug + " back on the phones");
    return c.json(await status());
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
    if (!Number.isSafeInteger(upTo)) refuseUnreadable();
    await lookedAside(db, upTo as number);
    await writeLog(db, who.name, "Has looked at the uploads set aside, up to number " + upTo);
    return c.json(await status());
  });

  /* ---------- reports and corrections ---------- */

  app.get("/api/admin/reports", async c => {
    await admin(c);
    return sparing(c, (await reportList(db, c.req.query("event") ?? "")) satisfies ReportLine[]);
  });

  app.get("/api/admin/reports/:id", async c => {
    await admin(c);
    const file = (await reportFile(db, c.req.param("id"))) ?? refuse(404, "This report is not on the server.");
    return c.json(file satisfies ReportFile);
  });

  app.put("/api/admin/fixes/:id", async c => {
    const who = await admin(c), fix = readFix(c.req.param("id"), await json(c));
    if (fix.field === "event" && !(await eventInfo(db, fix.value as string))) refuse(404, "The server does not know this event. Load it first.");
    const kept = (await keepFix(db, { ...fix, by: who.name })) ?? refuse(404, "This report is not on the server.");
    return c.json(kept);
  });
}

/** Everything the Setup screen shows. */
export async function statusOf(db: Sql, hasTbaKey: boolean, room: number | null): Promise<Status> {
  const { at = null, copiedAt = null, problem = null } = (await setting(db, "backup")) ?? {};
  const event = await activeEvent(db), tables = [await setting(db, "toolsProblem"), await viewProblem(db)];
  return {
    teamCode: showCode((await setting(db, "teamCode")) ?? ""),
    ourTeam: (await setting(db, "ourTeam")) ?? DEFAULT_TEAM,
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
    odd: event ? await countOdd(db, event.key) : 0,
    strays: event && (await countStrays(db, event)),
    changedAt: await lastNews(db),
    canStore: await canStore(db),
    room,
  };
}
