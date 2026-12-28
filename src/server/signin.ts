// Who may come in: secrets and their fingerprints, the team code, the cookie that keeps a phone signed in,
// and the check where a request comes from. The secrets themselves never stand in the code or in the database.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { canonical } from "../shared/text.ts";
import type { Version } from "../shared/types.ts";
import { isLocal } from "./config.ts";

export const makeSecret = () => randomBytes(32).toString("base64url");

/** The database keeps only fingerprints of secrets, so nobody can sign in with what a stolen backup holds. Photos have one too. */
export const fingerprint = (content: string | Uint8Array) => createHash("sha256").update(content).digest("hex");

/** Takes the same time wherever the first difference is, so nobody can guess a secret letter by letter. */
export const sameText = (a: string, b: string) => timingSafeEqual(Buffer.from(fingerprint(a)), Buffer.from(fingerprint(b)));

/** Phones get every published version with it. Whoever has only the team code cannot make one, so nobody can bring back what never was. */
export const sealOf = (key: string, { seal: _, ...version }: Version) => createHmac("sha256", key).update(canonical(version)).digest("hex");

/* ---------- the team code ---------- */

/* It is typed by hand from a wall or a screen. So there is nothing in it that looks like something else,
   and no vowel, so that it never spells a word by accident. */
const LETTERS = "CDFGHJKMNPQRTVWXY34679";
export const makeTeamCode = () => Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
export const showCode = (code: string) => code.slice(0, 4) + "-" + code.slice(4);
/** What was typed, in any case and with or without the dash. */
export const plainCode = (typed: string) => typed.toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * Wrong codes slow down everybody's tries a little. Blocking the address would lock out a whole school that shares one,
 * and an attacker could fake the header that names it.
 */
export function slowDown(step = 50, most = 2000) {
  let wrong: number[] = [];
  return {
    async wait(): Promise<void> {
      wrong = wrong.filter(at => at > Date.now() - 60_000);
      await new Promise(done => setTimeout(done, Math.min(most, wrong.length * step)));
    },
    missed: () => {
      wrong.push(Date.now());
      if (wrong.length > 500) wrong = wrong.slice(-500);
    },
  };
}

/* ---------- the cookie ---------- */

const NAME = "device", DAYS = 400; // the most a browser accepts

/** Scripts cannot read it. Without https a browser would drop a secure cookie, so localhost gets a plain one. */
export function giveCookie(c: Context, value: string, publicUrl: string): void {
  const secure = !isLocal(new URL(publicUrl).hostname);
  setCookie(c, NAME, value, { httpOnly: true, sameSite: "Lax", secure, path: "/", maxAge: DAYS * 24 * 60 * 60 });
}

/** The id of the device and its secret. */
export function readCookie(c: Context): [id: string, secret: string] | null {
  const [, id, secret] = /^([\w-]+)\.([\w-]+)$/.exec(getCookie(c, NAME) ?? "") ?? [];
  return id && secret ? [id, secret] : null;
}

/** Another web page must not be able to change anything with the cookie of a person who happens to be signed in here. */
export function comesFromOutside(c: Context, publicUrl: string): boolean {
  const site = c.req.header("sec-fetch-site"), origin = c.req.header("origin");
  if (site) return site !== "same-origin" && site !== "none";
  if (!origin) return false; // not a browser
  const host = URL.parse(origin)?.host; // none for "null", which is what a page in a sandbox says
  return origin !== publicUrl && (!host || host !== c.req.header("host"));
}
