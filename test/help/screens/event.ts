// Changes on the server, as an admin would make them.
import { designFile } from "../../../src/server/db/designs.ts";
import { eventInfo, saveTyped } from "../../../src/server/db/events.ts";
import { publish } from "../../../src/server/db/publish.ts";
import { saveSetting, setting } from "../../../src/server/db/settings.ts";
import type { Doc, EventInfo, FormDoc, Item, Version } from "../../../src/shared/types.ts";
import type { Stage } from "./stage.ts";

/** Another event is active while the work goes on, or none. It is like the demo event, with these changes. */
export async function withEvent(stage: Stage, change: Partial<EventInfo> | null, work: () => Promise<void>): Promise<void> {
  const before = await setting(stage.db, "event"), event = (await eventInfo(stage.db, before))!;
  try {
    const key = "2027other";
    await stage.db.query("delete from app.events where key = $1", [key]); // the one of another test may have been for practice
    if (change) await saveTyped(stage.db, { ...event, ...change, key });
    await saveSetting(stage.db, "event", change ? key : null);
    await work();
  } finally {
    await saveSetting(stage.db, "event", before);
  }
}

/** Publishes a form or another design in the place of the live one. */
export async function publishNow(stage: Stage, slug: string, change: (doc: any) => Doc): Promise<Version> {
  const live = await designFile(stage.db, slug), doc = change(structuredClone(live?.doc));
  const wish = { doc, base: live?.base ?? null, note: "", same: [] as { key: string; now: string }[] };
  return publish(stage.db, slug, wish, "Sam");
}
export const putAway = (stage: Stage, slug: string): Promise<unknown> =>
  stage.db.query("update app.designs set put_away = true where slug = $1", [slug]);

/** A small form with one question of the wanted type. */
export function smallForm(title: string, about: FormDoc["about"], type = "text"): FormDoc {
  const name = title.toLowerCase(), item: Item = { id: "q_" + name, type, label: title + " question", width: "full", set: {} };
  return { kind: "form", title, about, pages: [{ id: "p_" + name, title: "Only", items: [item] }] };
}
