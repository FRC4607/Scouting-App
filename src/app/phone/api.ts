// Calls to our server. An answer counts only when it is our own JSON, because a Wi-Fi sign-in page answers 200 with HTML.
import { ref } from "vue";
import type { ApiError } from "../../shared/api.ts";
import { waits } from "./waits.ts";

/** Our server answered lately. The browser only knows whether there is some network, so it is believed until the first answer. */
export const online = ref(navigator.onLine);
addEventListener("offline", () => { online.value = false; });

/** A call that did not bring what it asked for. The message is a sentence for the person in front of the screen. */
export class Failed extends Error {
  status: number; // 0 when nothing came back
  ours: boolean; // our own server said so, which means that the connection is fine
  constructor(message: string, status: number, ours: boolean) {
    super(message);
    this.status = status;
    this.ours = ours;
  }
}
export const mustJoin = (e: unknown): boolean => e instanceof Failed && e.ours && e.status === 401;

/** What came back, and when by the clock of the server. */
interface Came<T> {
  reply: T;
  at: string | null;
}

const SILENT = "The server does not answer. Check the signal and try again.";

interface More {
  headers?: Record<string, string>;
  patience?: number; // ms, for a call that sends nothing; what it sends gets more time
}
/** Bytes that a very slow connection sends in a millisecond: 5 KB a second. */
const SLOW = 5;

export async function call<T>(method: string, path: string, body?: object, more: More = {}): Promise<Came<T>> {
  const { headers, patience = waits.reply } = more;
  const isPicture = body instanceof ArrayBuffer, data = isPicture ? body : body && JSON.stringify(body);
  const size = new Blob(data ? [data] : []).size;
  const response = await fetch(path, {
    method,
    body: data,
    headers: body ? { "content-type": isPicture ? "image/jpeg" : "application/json", ...headers } : {},
    cache: "no-cache", // ask the server every time; it says quickly when nothing is new
    signal: AbortSignal.timeout(patience + size / SLOW),
  }).catch(() => null);
  const reply = (await response?.json().catch(() => null)) as Partial<ApiError> | null | undefined;
  const ours = !!response && !!reply && typeof reply === "object" && (response.ok || typeof reply.error === "string");
  online.value = ours;
  if (!ours) throw new Failed(SILENT, response?.status ?? 0, false);
  if (!response.ok) throw new Failed(reply.error!, response.status, true);
  return { reply: reply as T, at: timeOf(response) };
}

/** The header leaves out the fraction of a second, so it is rounded up. */
function timeOf(response: Response): string | null {
  const time = Date.parse(response.headers.get("date") ?? "");
  return Number.isNaN(time) ? null : new Date(time + 1000).toISOString();
}

/** The address of a picture on the server, or null when it cannot be had now. */
export async function pictureOnServer(id: string): Promise<string | null> {
  if (!online.value) return null;
  const address = "/api/photos/" + id;
  const response = await fetch(address, { method: "HEAD", signal: AbortSignal.timeout(waits.reply) }).catch(() => null);
  return response?.ok && response.headers.get("content-type")?.startsWith("image/") ? address : null;
}

/** A table for a spreadsheet, as a whole, so that a lost connection ends with a sentence and not with half a file. */
export async function fetchTable(address: string): Promise<Blob> {
  const answer = await fetch(address, { signal: AbortSignal.timeout(waits.bundle) }).catch(() => null);
  if (answer?.ok && answer.headers.get("content-type")?.startsWith("text/csv")) {
    const table = await answer.blob().catch(() => null);
    if (table) return table;
  }
  const said = (await answer?.json().catch(() => null)) as Partial<ApiError> | null | undefined;
  throw new Error(said?.error ?? SILENT);
}
