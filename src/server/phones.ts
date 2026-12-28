// The addresses that phones use: joining, everything they need without signal, and sending what they hold.
import type { Context, Hono } from "hono";
import { PHOTO_HEADERS, type HelloReply, type Me, type NewResults, type PhotoReceipt, type Receipt, type VersionReceipt } from "../shared/api.ts";
import { UUID } from "../shared/text.ts";
import { setAside, sizeAside } from "./db/aside.ts";
import { bundleFor, lacking } from "./db/bundle.ts";
import { isNameTaken, join, lendRights, sawDevice, signedIn } from "./db/people.ts";
import { countPhotos, keepPhoto, photosById } from "./db/photos.ts";
import { handBack } from "./db/publish.ts";
import { keepReport } from "./db/reports.ts";
import { newResults } from "./db/results.ts";
import { setting } from "./db/settings.ts";
import { logProblem, refuse, refuseUnreadable } from "./errors.ts";
import { hasPhoto, inTurn, photoFile, readPhoto, writeSafely } from "./files.ts";
import { isText, readHello, readPerson, sparing } from "./read.ts";
import type { Ask, Deps } from "./routes.ts";
import { fingerprint, giveCookie, plainCode, readCookie, sameText } from "./signin.ts";
import { readReport, readVersion } from "./upload.ts";

/** The last free space on the disk is for reports. */
const LEAST = 1e9; // bytes
/** From one phone, and no real one comes near it: photos in three days, and bytes that were set aside. */
const MOST_PHOTOS = 2000, MOST_ASIDE = 200e6;
/** The phone keeps its copy and tries again by itself. */
const noRoom = () => refuse(507, "The server has no room for this right now. It stays on the phone and is sent later.");

export function phoneRoutes(app: Hono, { db, publicUrl, data, room, published }: Deps, { joined, json, tries }: Ask): void {
  const isFull = async () => ((await room()) ?? Infinity) < LEAST;
  /** For what the server cannot take as it is. */
  async function putAside(upload: Parameters<typeof setAside>[1]): Promise<string> {
    if ((await isFull()) || (await sizeAside(db, upload.installation)) > MOST_ASIDE) noRoom();
    return setAside(db, upload);
  }

  app.post("/api/join", async c => {
    const body = await json(c);
    await tries.wait();
    const code = isText(body.code) ? plainCode(body.code) : "";
    if (!sameText(code, (await setting(db, "teamCode"))!)) {
      tries.missed();
      refuse(403, "That is not the team code. Check it with an admin.");
    }
    const { name, installation } = readPerson(body);
    if (body.sameName !== true && (await isNameTaken(db, name, installation)))
      refuse(409, "Another phone has the name " + name + " already. If that is you as well, tap the button once more. "
        + "If not, add a letter to your name, such as " + name + " M, or both of you are sent to the same robot.");
    const cookie = readCookie(c), before = cookie && (await signedIn(db, ...cookie));
    const staysAdmin = before?.installation === installation && before.admin && !before.adminUntil;
    const { me, cookie: fresh } = await join(db, name, installation, staysAdmin);
    giveCookie(c, fresh, publicUrl);
    return c.json(me);
  });

  app.post("/api/leave", async c => {
    const me = await joined(c);
    if (me.admin && !me.adminUntil) refuse(409, "This device belongs to an admin. Another admin can remove it in Setup.");
    await lendRights(db, me.device, 0);
    return c.json({ ...me, admin: false, adminUntil: null } satisfies Me);
  });

  app.get("/api/bundle", async c => {
    const bundle = await bundleFor(db, await joined(c));
    return sparing(c, bundle, bundle.tag);
  });

  app.post("/api/hello", async c => {
    const who = await joined(c), hello = readHello(await json(c), who.name);
    const lacks = await lacking(db, hello, who.installation, data);
    await sawDevice(db, who.device, hello, lacks.reports.length + lacks.photos.length);
    const { store, tag } = await bundleFor(db, { ...who, name: hello.name });
    return c.json({ store, tag, lacks } satisfies HelloReply);
  });

  app.put("/api/reports/:id", async c => {
    const { installation } = await joined(c), id = idOf(c), raw = await bytesOf(c);
    const { good, why, revision, hash } = await readReport(id, raw);
    const kept = good ? await orWhy(keepReport(db, installation, good)) : why;
    if (typeof kept !== "string") return c.json(kept satisfies Receipt);
    const aside = await putAside({ what: "report", key: id, hash, raw, why: kept, installation });
    return c.json({ id, revision, hash, aside } satisfies Receipt);
  });

  app.put("/api/versions/:id", async c => {
    const { installation, name } = await joined(c), id = idOf(c), raw = await bytesOf(c);
    const { good, why, hash } = await readVersion(id, raw);
    const problem = good ? await orWhy(handBack(db, good, name)) : why;
    if (problem === null) {
      published();
      return c.json({ id, hash } satisfies VersionReceipt);
    }
    const aside = await putAside({ what: "version", key: id, hash, raw, why: problem, installation });
    return c.json({ id, hash, aside } satisfies VersionReceipt);
  });

  app.put("/api/photos/:id", async c => {
    const { installation } = await joined(c), id = idOf(c), bytes = await bytesOf(c);
    const said = (name: string) => c.req.header(name) ?? "";
    const report = said(PHOTO_HEADERS.report), question = said(PHOTO_HEADERS.question), sha256 = said(PHOTO_HEADERS.sha256);
    const hasPlace = UUID.test(id) && UUID.test(report) && isText(question, 80);
    if (!hasPlace) refuse(400, "This photo does not say where it belongs. Take it again.");
    if (fingerprint(bytes) !== sha256) refuse(400, "The photo was damaged on the way. It has to be sent again.");
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) refuse(400, "This is not a photo. Take it again.");
    await inTurn(id, async () => {
      const [held] = await photosById(db, [id]), isSame = held?.sha256 === sha256;
      if (held && !isSame && held.installation !== installation) refuse(400, "Another phone made this photo.");
      if (isSame && (await hasPhoto(data, id, held!.bytes))) return;
      if ((await isFull()) || (!held && (await countPhotos(db, installation)) >= MOST_PHOTOS)) noRoom();
      await writeSafely(photoFile(data, id), bytes);
      await keepPhoto(db, { id, report, question, installation, sha256, bytes: bytes.length });
    });
    return c.json({ id, sha256 } satisfies PhotoReceipt);
  });

  app.get("/api/results", async c => {
    const { admin } = await joined(c), after = Number(c.req.query("after") ?? 0);
    if (!Number.isSafeInteger(after)) refuseUnreadable();
    const analysisAt = c.req.header("x-analysis-at") ?? "";
    return c.json((await newResults(db, c.req.query("event") ?? "", after, admin, analysisAt)) satisfies NewResults);
  });

  app.get("/api/photos/:id", async c => {
    await joined(c);
    const id = idOf(c), bytes = UUID.test(id) ? await readPhoto(data, id) : null;
    if (!bytes) return refuse(404, "This photo is not on the server.");
    return c.body(bytes, 200, { "content-type": "image/jpeg", "cache-control": "private, max-age=31536000, immutable" });
  });
}

function idOf(c: Context): string {
  const id = c.req.param("id") ?? "";
  return /^[\w-]{1,80}$/.test(id) ? id : refuse(404, "The server has nothing at this address.");
}

const bytesOf = async (c: Context) => new Uint8Array(await c.req.arrayBuffer());

/**
 * What the database refuses for its content becomes a sentence, so that it is set aside and not sent for ever. All other trouble goes on
 * as an error. PostgreSQL has codes for data it cannot take (22) and for limits of its own (54). All that are known are caught before.
 */
async function orWhy<T>(work: Promise<T>): Promise<T | string> {
  try {
    return await work;
  } catch (e) {
    if (!/^(22|54)/.test((e as { code?: string }).code ?? "")) throw e;
    logProblem("The database did not take an upload", e);
    return "The database could not store it.";
  }
}
