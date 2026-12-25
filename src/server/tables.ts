// The table of a form as a file for a spreadsheet: one row per report, one column per question ever published.
// It is for admins, or for everybody who has the link with the key. Programs that read the database get theirs from db/views.ts.
import type { Hono } from "hono";
import { cell, isEmpty } from "../shared/answers.ts";
import { byPlay, sideOf } from "../shared/schedule.ts";
import type { Asked } from "../shared/types.ts";
import { designBy } from "./db/designs.ts";
import { activeEvent } from "./db/events.ts";
import { resultsOf, type ResultRow } from "./db/reports.ts";
import { setting } from "./db/settings.ts";
import { refuse } from "./errors.ts";
import type { Ask, Deps } from "./routes.ts";
import { fingerprint, sameText } from "./signin.ts";

export function tableRoutes(app: Hono, { db }: Deps, { admin }: Ask): void {
  const isRightKey = async (key: string) => sameText(fingerprint(key), (await setting(db, "exportKey")) ?? "");

  app.get("/export/:file", async c => {
    const key = c.req.query("key"), withNames = key === undefined; // whoever has the link does not see who scouted
    if (withNames) await admin(c);
    else if (!(await isRightKey(key))) refuse(403, "This link does not work any more. Ask an admin for a new one.");

    const slug = /^(\w+)\.csv$/.exec(c.req.param("file"))?.[1] ?? "", design = await designBy(db, "slug", slug);
    if (design?.kind !== "form") return refuse(404, "There is no form with this name.");
    const event = c.req.query("event") ?? (await activeEvent(db))?.key ?? "";
    const rows = (await resultsOf(db, event, design.id)).filter(row => row.counted).sort(byMatchAndSeat);
    return c.body(csvOf(design.asked, rows, withNames), 200, {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="' + slug + "_" + event.replace(/\W/g, "") + '.csv"',
    });
  });
}

function byMatchAndSeat({ report: a }: ResultRow, { report: b }: ResultRow): number {
  const match = (key: string | null) => ({ key: key ?? "", time: null, red: [], blue: [] });
  return byPlay(match(a.match), match(b.match)) || (a.seat ?? "").localeCompare(b.seat ?? "");
}

/* ---------- the file ---------- */

const FIRST = ["event", "match", "team", "alliance", "seat", "scout", "outcome", "form_version", "saved_at", "not_tapped"];

/** Column names are permanent and new ones are only added at the end, so a spreadsheet built on this keeps working. */
export function csvOf(asked: Asked[], rows: ResultRow[], withNames: boolean): string {
  const lines = [[...FIRST, ...asked.map(q => q.column)], ...rows.map(row => lineOf(row, asked, withNames))];
  const mark = String.fromCharCode(0xfeff); // makes Excel read accents correctly
  return mark + lines.map(line => line.map(quote).join(",") + "\r\n").join("");
}

function lineOf({ report: r, form_version, problems }: ResultRow, asked: Asked[], withNames: boolean): string[] {
  const column = new Map(asked.map(q => [q.id, q.column])), away = r.outcome === "no_show";
  const answerTo = (q: Asked): string => {
    const answer = r.answers[q.id];
    if (away && (q.kind !== "text" || isEmpty(answer))) return "did not play"; // only what the scout wrote about it says something
    return problems[q.id] ? "does not fit" : cell(answer, q); // a damaged answer must not stop the whole table
  };
  return [
    r.event, r.match ?? "", r.team ?? "", r.seat ? sideOf(r.seat) : "", r.seat ?? "", withNames ? r.scout : "",
    away ? "did not play" : "played", String(form_version), r.savedAt, r.untapped.map(id => column.get(id)).filter(Boolean).join(" "),
    ...asked.map(answerTo),
  ];
}

/** Text that starts like a formula gets a quote mark in front, so a comment can never run anything in a spreadsheet. Some skip spaces there. */
const quote = (t: string) => '"' + (/^\s*[=+@-]/.test(t) && !/^-?[0-9.]+$/.test(t) ? "'" : "") + t.replaceAll('"', '""') + '"';
