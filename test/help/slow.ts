// A test that does not wait for what it needs fails only on a slow computer, such as those of GitHub. These two let it fail on a laptop too:
// with SLOW=6 every page is six times as slow, and with LATE=700 every server in a test answers up to 700 ms later.
import { Server, type IncomingMessage } from "node:http";
import type { Page } from "playwright-core";

const SLOW = Number(process.env.SLOW ?? 1);
/** For a test that makes the app less patient: it still has to wait for an answer that is only late. */
export const LATE = Number(process.env.LATE ?? 0);

export async function slowDown(page: Page): Promise<void> {
  if (SLOW <= 1) return;
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate: SLOW });
}

if (LATE) {
  const { emit } = Server.prototype;
  Server.prototype.emit = function (this: Server, name: string, ...all: unknown[]): boolean {
    if (name !== "request") return emit.call(this, name, ...all);
    // A page that has been closed meanwhile asks nothing any more. Its question must not come in the middle of the next test.
    setTimeout(() => { if (!(all[0] as IncomingMessage).socket.destroyed) emit.call(this, name, ...all); }, Math.random() * LATE);
    return true;
  };
}
