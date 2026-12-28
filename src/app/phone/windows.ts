// Several windows of this app can be open on one phone, for example a tab and the installed app.
// They tell each other what changed, and only one of them sends at a time.
import { newId } from "../../shared/text.ts";
import { waits } from "./waits.ts";

/** Different in every window and after every reload. */
export const THIS_WINDOW = newId("w");

/** What one window has changed, so that the others look at it again. */
type News =
  | { report: string } // id of a report that was changed, or taken away
  | { bundle: true | "end" }
  | { skipped: true } // a match that was skipped
  | { seat: true } // the robot this phone watches
  | { agreed: string[] | null } // see compare.ts
  | { sending: true }; // nothing has changed, but the window that sends is awake

const channel = new BroadcastChannel("scouting");
export const tell = (news: News): void => channel.postMessage(news);
export const onNews = (hear: (news: News) => void): void => channel.addEventListener("message", e => hear(e.data as News));

/* ---------- taking turns ---------- */

let heardAt = -Infinity; // when another window last said that it is sending
onNews(news => { if ("sending" in news) heardAt = performance.now(); });
let running = 0; // pieces of work in this window

/**
 * Runs the work while no other window does. A window the phone has put to sleep in the middle of sending would keep its turn for good.
 * So after a long silence the window in front takes the turn, and `stop` tells the sleeper when it wakes up.
 */
export async function alone(work: (stop: AbortSignal) => Promise<void>): Promise<void> {
  const over = new AbortController(), run = () => awake(() => work(over.signal));
  let done = false;
  try {
    while (!done) {
      done = await myTurn(run, { signal: AbortSignal.timeout(waits.silence) });
      const isAsleep = !running && performance.now() - heardAt >= waits.silence;
      if (!done && isAsleep && !document.hidden) done = await myTurn(run, { steal: true });
    }
  } finally {
    over.abort();
  }
}

/** Runs the work and says all the while that this window is awake, because a single upload can take longer than the silence. */
async function awake(work: () => Promise<void>): Promise<void> {
  const pulse = setInterval(() => tell({ sending: true }), waits.silence / 4);
  running++;
  try {
    await work();
  } finally {
    clearInterval(pulse);
    running--;
  }
}

/** False when it was not this window's turn for a long time. */
async function myTurn(run: () => Promise<void>, how: LockOptions): Promise<boolean> {
  let started = false;
  try {
    await navigator.locks.request("send", how, () => { started = true; return run(); });
    return true;
  } catch (e) {
    const wasTaken = e instanceof DOMException && e.name === "AbortError"; // by another window, while this one slept
    const timedOut = e instanceof DOMException && e.name === "TimeoutError";
    if (started && !wasTaken) throw e;
    if (!started && !wasTaken && !timedOut) throw e; // locks unavailable; avoid spinning at 100% CPU
    return started;
  }
}
