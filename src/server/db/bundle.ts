// Everything a phone needs to work without signal, and what the server lacks of what a phone holds.
import type { Bundle, Design, Held, HeldPhoto, Hello, HelloReply, Me } from "../../shared/api.ts";
import { hashOf } from "../../shared/text.ts";
import { hasPhoto } from "../files.ts";
import { sealOf } from "../signin.ts";
import { liveDesigns } from "./designs.ts";
import { activeEvent } from "./events.ts";
import type { Sql } from "./open.ts";
import { photosById } from "./photos.ts";
import { placesReported } from "./reports.ts";
import { DEFAULT_TEAM, setting } from "./settings.ts";

/** The tag is worked out from everything else, so nobody can change something and forget to change the tag. */
export async function bundleFor(db: Sql, me: Me): Promise<Bundle> {
  const key = (await setting(db, "sealKey"))!, event = await activeEvent(db);
  /** Who has changed a result screen or the look, and why, is only for admins. About a form every scout reads it. */
  const asSeen = ({ live, ...design }: Design): Design => {
    const version = me.admin || design.kind === "form" ? live : { ...live, by: "", note: "" };
    return { ...design, live: { ...version, seal: sealOf(key, version) } };
  };
  const inside: Omit<Bundle, "tag"> = {
    store: (await setting(db, "store"))!,
    designs: (await liveDesigns(db)).map(asSeen),
    away: (await liveDesigns(db, true)).map(asSeen),
    event,
    seats: (await setting(db, "seats")) ?? {},
    reported: event ? await placesReported(db, event.key) : {},
    me,
    ourTeam: (await setting(db, "ourTeam")) ?? DEFAULT_TEAM,
    backedUpAt: (await setting(db, "backup"))?.copiedAt ?? null,
  };
  return { ...inside, tag: (await hashOf(inside)).slice(0, 20) };
}

type Listed = Pick<Hello, "reports" | "photos" | "versions">;
const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map(row => [row.id, row]));

/**
 * The phone lists what it holds, the server says what it does not have. One rule for a lost answer, a lost photo and a restored backup.
 * What this phone sent and the server set aside counts as here. Otherwise the phone would send it again for ever.
 * It does not count for other phones: theirs may be a good copy of what came from this one damaged.
 */
export async function lacking(db: Sql, hello: Listed, installation: string, data: string): Promise<HelloReply["lacks"]> {
  const ids = hello.reports.map(r => r.id);
  const reports = byId(await db.query<Held>("select id, revision, hash from app.reports where id = any($1::text[])", [ids]));
  const versions = byId(await db.query<{ id: string }>("select id from app.design_versions where id = any($1::text[])", [hello.versions]));
  const aside = await db.query("select key, hash from app.set_aside where key = any($1::text[]) and installation = $2",
    [[...ids, ...hello.versions], installation]);
  const isAside = new Set(aside.flatMap(({ key, hash }) => [key, key + " " + hash]));
  const photos = byId(await photosById(db, hello.photos.map(p => p.id)));

  const hasReport = ({ id, revision, hash }: Held) => {
    const here = reports.get(id), isNewer = here && here.revision > revision;
    const isSame = here && here.revision === revision && here.hash === hash;
    return isNewer || isSame || isAside.has(id + " " + hash);
  };
  const hasPicture = async ({ id, sha256 }: HeldPhoto) => {
    const here = photos.get(id);
    return here?.sha256 === sha256 && hasPhoto(data, id, here.bytes); // the file can be gone although the database knows it
  };
  const pictures = await Promise.all(hello.photos.map(hasPicture));
  return {
    reports: hello.reports.filter(r => !hasReport(r)).map(r => r.id),
    photos: hello.photos.filter((_, n) => !pictures[n]).map(p => p.id),
    versions: hello.versions.filter(id => !versions.has(id) && !isAside.has(id)),
  };
}
