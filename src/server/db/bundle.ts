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
import { setting } from "./settings.ts";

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
    backedUpAt: (await setting(db, "backup"))?.copiedAt ?? null,
  };
  return { ...inside, tag: (await hashOf(inside)).slice(0, 20) };
}

type Listed = Pick<Hello, "reports" | "photos" | "versions">;

/**
 * The phone lists what it holds, the server says what it does not have. One rule for a lost answer, a lost photo and a restored backup.
 * What this phone sent and the server set aside counts as here. Otherwise the phone would send it again for ever.
 * It does not count for other phones: theirs may be a good copy of what came from this one damaged.
 */
export async function lacking(db: Sql, hello: Listed, installation: string, data: string): Promise<HelloReply["lacks"]> {
  const ids = hello.reports.map(r => r.id);
  const reports = await db.query("select id, revision, hash from app.reports where id = any($1::text[])", [ids]);
  const versions = await db.query("select id from app.design_versions where id = any($1::text[])", [hello.versions]);
  const aside = await db.query("select key, hash from app.set_aside where key = any($1::text[]) and installation = $2",
    [[...ids, ...hello.versions], installation]);
  const photos = await photosById(db, hello.photos.map(p => p.id));

  const hasReport = ({ id, revision, hash }: Held) => {
    const here = reports.find(r => r.id === id), isNewer = here && here.revision > revision;
    const isSame = here && here.revision === revision && here.hash === hash;
    return isNewer || isSame || aside.some(a => a.key === id && a.hash === hash);
  };
  const hasPicture = ({ id, sha256 }: HeldPhoto) => {
    const here = photos.find(p => p.id === id);
    return here?.sha256 === sha256 && hasPhoto(data, id, here.bytes); // the file can be gone although the database knows it
  };
  const hasVersion = (id: string) => versions.some(v => v.id === id) || aside.some(a => a.key === id);
  return {
    reports: hello.reports.filter(r => !hasReport(r)).map(r => r.id),
    photos: hello.photos.filter(p => !hasPicture(p)).map(p => p.id),
    versions: hello.versions.filter(id => !hasVersion(id)),
  };
}
