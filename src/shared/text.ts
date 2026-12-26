// Text that phones and the server have to write in exactly the same way: ids, fingerprints, and numbers and lists in words.

const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");

/** "q_7f3a9c21d0b4": random, so two people on two phones never make the same one. */
export const newId = (prefix: string) => prefix + "_" + hex(crypto.getRandomValues(new Uint8Array(6)));

/** A random UUID. Works without HTTPS too, unlike crypto.randomUUID. */
export function uuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = hex(b);
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-");
}
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** JSON with sorted keys, so the same content always gives the same text, also after a trip through the database. */
export function canonical(x: unknown): string {
  if (Array.isArray(x)) return "[" + x.map(v => canonical(v === undefined ? null : v)).join(",") + "]";
  if (x && typeof x === "object") {
    const o = x as Record<string, unknown>;
    return "{" + Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => JSON.stringify(k) + ":" + canonical(o[k])).join(",") + "}";
  }
  return JSON.stringify(x) ?? "null";
}

export async function sha256(data: string | Uint8Array<ArrayBuffer> | ArrayBuffer): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}
export const hashOf = (x: unknown) => sha256(canonical(x));

/** Text that every database accepts: no zero characters and no half emoji, which both make PostgreSQL refuse the whole report. */
export function clean<T>(x: T): T {
  if (typeof x === "string") return x.toWellFormed().replaceAll(String.fromCharCode(0), "") as T;
  if (Array.isArray(x)) return x.map(clean) as T;
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [clean(k), clean(v)])) as T;
  return x;
}

export const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/* ---------- for people to read ---------- */

/** "1 phone", "3 phones" */
export const count = (n: number, one: string, many = one + "s"): string => n + " " + (n === 1 ? one : many);

/** Phones and the plan know people only by their first names, and people write a name in more than one way. */
export const isSame = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** With a period at its end, and with only one mark. In a list on the screen the same words stand without it. */
export const sentence = (words: string): string => (/[.?!…]$/.test(words) ? words : words + ".");

/** "Mia", "Mia and Theo", "Mia, Theo and Sam" */
export const list = (words: string[]): string => (words.length < 2 ? words.join() : words.slice(0, -1).join(", ") + " and " + words.at(-1));
