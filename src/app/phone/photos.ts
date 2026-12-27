// Photos: made smaller, turned upright and stored on this phone before anything else happens to them.
import { ref } from "vue";
import { itemsOf, kindOf } from "../../shared/form.ts";
import { sha256, uuid } from "../../shared/text.ts";
import type { FormDoc, Report, Version } from "../../shared/types.ts";
import { pictureOnServer } from "./api.ts";
import { entries, newMark, photosHere, rewrite, shownHere, type Photo } from "./entries.ts";
import { isLost } from "./states.ts";
import { hasRoomForPhotos, read } from "./store.ts";

const LONG_SIDE = 1600; // px, of a photo
const QUALITY = 0.8; // of a JPEG

/** How many photos are being made smaller right now. */
export const making = ref(0);

/** What a photo is an answer to. */
interface Target {
  report: string;
  question: string;
}
const inWork = new Map<Promise<string>, Target>();
let turn: Promise<unknown> = Promise.resolve();

/** Stores a picture for a question of an open form and gives its id. Rejects with a sentence. */
export async function keepPhoto(file: Blob, target: Target): Promise<string> {
  // One after the other: a picture of 48 megapixels needs 200 MB while it is open.
  const photo = turn.then(() => make(file, target));
  turn = photo.catch(() => {});
  inWork.set(photo, target);
  making.value++;
  try {
    return await photo;
  } finally {
    inWork.delete(photo);
    making.value--;
  }
}

/** Resolves when no photo of this report is being made any more. Rejects with its sentence when one did not work. */
export async function allMade(report: string): Promise<void> {
  for (;;) {
    const next = [...inWork].find(([, target]) => target.report === report);
    if (!next) return;
    await next[0];
  }
}

async function make(file: Blob, target: Target): Promise<string> {
  if (!(await hasRoomForPhotos())) {
    throw new Error("This phone is almost full, so it takes no more photos. Reports still fit. Delete something else on it and try again.");
  }
  const bytes = await shrink(file), id = uuid(), hash = await sha256(bytes);
  // The picture and its place in the draft are stored in one step, so a killed browser cannot separate them.
  await rewrite(target.report, async (old, d) => {
    const entry = shownHere(old), form = await d.get<Version<FormDoc>>("versions", entry.draft.version);
    const label = form && itemsOf(form.doc).find(i => i.id === target.question)?.label;
    const photo: Photo = { id, question: target.question, label: label ?? "", sha256: hash, sent: null, refused: 0 };
    return { ...entry, draft: withPhoto(entry.draft, photo), photos: [...entry.photos, photo], edit: newMark() };
  }, { strict: true, picture: { id, bytes } });
  unseen.set(id, target);
  return id;
}

/**
 * Upright and no longer than this on its longer side. An <img> does it, because every browser turns it upright and copes with very big
 * pictures. A logo has to be a PNG: in a JPEG everything one can see through turns black.
 */
export async function shrink(file: Blob, longest = LONG_SIDE, type: "image/jpeg" | "image/png" = "image/jpeg"): Promise<ArrayBuffer> {
  const image = new Image(), address = URL.createObjectURL(file);
  try {
    await new Promise((ok, no) => { image.onload = ok; image.onerror = no; image.src = address; });
    const scale = Math.min(1, longest / Math.max(image.naturalWidth, image.naturalHeight)), canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const pen = canvas.getContext("2d")!;
    pen.imageSmoothingQuality = "high";
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    const small = await new Promise<Blob>((ok, no) => canvas.toBlob(b => (b ? ok(b) : no(new Error("empty"))), type, QUALITY));
    canvas.width = 0; // Safari gives the memory back only this way
    return await small.arrayBuffer(); // Safari loses Blobs that are stored
  } catch {
    throw new Error("This phone cannot open that file as a picture. Take the photo again or pick another one.");
  } finally {
    URL.revokeObjectURL(address);
  }
}

/** The photos of a report in the order of its questions. Those the scout took out are not in it, so their bytes go. */
export function photosOf(report: Report, doc: FormDoc, known: Photo[]): Photo[] {
  return itemsOf(doc).filter(item => kindOf(item) === "photos").flatMap(item => {
    const ids = (report.answers[item.id] ?? []) as string[];
    return ids.map(id => known.find(p => p.id === id) ?? { id, question: item.id, label: item.label, sha256: "", sent: null, refused: 0 });
  });
}

/* ---------- photos the screen has not seen yet ---------- */

// The scout can go to the next page while a photo is still being made. Then nobody adds it to the draft the screen holds.
// It is in the stored draft already, and it is put into every copy that comes from the screen until one brings it along.
const unseen = new Map<string, Target>();

export function withUnseen(draft: Report): Report {
  for (const [id, { report, question }] of unseen) {
    if (report !== draft.id) continue;
    const complete = withPhoto(draft, { id, question });
    if (complete === draft) unseen.delete(id); // The screen knows it now. A later draft without it means that the scout took it out.
    draft = complete;
  }
  return draft;
}
/** The screen opens the stored draft now, so it knows all of its photos. */
export function allSeen(report: string): void {
  for (const [id, target] of unseen) if (target.report === report) unseen.delete(id);
}

function withPhoto(draft: Report, { id, question }: { id: string; question: string }): Report {
  const old = draft.answers[question], ids = Array.isArray(old) ? old : [];
  return ids.includes(id) ? draft : { ...draft, answers: { ...draft.answers, [question]: [...ids, id] } };
}

/* ---------- showing ---------- */

const addresses = new Map<string, string>(); // one for every picture that was shown

/** An address for an <img>. Null when the picture is lost, or neither on this phone nor on the server. Rejects when nobody can say that. */
export async function picture(id: string): Promise<string | null> {
  if (entries.value.some(e => e.photos.some(p => p.id === id && isLost(p, photosHere.value)))) return null;
  const known = addresses.get(id);
  if (known) return known;
  const bytes = await read(d => d.get<ArrayBuffer>("photos", id));
  if (!bytes) return pictureOnServer(id);
  const address = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
  addresses.set(id, address);
  return address;
}
