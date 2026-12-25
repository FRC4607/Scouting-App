// What every browser test of the phone needs: the test page, the stand-in server and Chrome. Every test gets a server world of its own.
import { after, before } from "node:test";
import type { Browser, BrowserContext, BrowserContextOptions, Page } from "playwright-core";
import { newDevice, startChrome } from "../browser.ts";
import { withPort } from "../ports.ts";
import { buildSite, type Site } from "../site.ts";
import { joined } from "./scout.ts";
import { standIn, type StandIn, type World } from "./server.ts";

export const SCREEN = { viewport: { width: 390, height: 844 } };

interface Stage {
  site: Site;
  server: StandIn;
  chrome: Browser;
  /** A fresh world and a phone that has not opened it yet. */
  fresh(more?: BrowserContextOptions): Promise<{ world: World; address: string; phone: BrowserContext }>;
  /** A fresh world and a phone that has joined it. The query makes the app wait shorter or longer, see page/hurry.ts. */
  begin(query?: string): Promise<{ world: World; address: string; phone: BrowserContext; page: Page }>;
}

/** Call it once at the top of a test file, with a port nobody else uses. Service workers only run in the tests that are about them. */
export function stage(port: number, serviceWorkers: "allow" | "block" = "block"): Stage {
  let worlds = 0;
  const here = {
    async fresh(more = {}) {
      const host = "w" + ++worlds, world = await here.server.world(host);
      return { world, address: here.server.address(host), phone: await newDevice(here.chrome, { ...SCREEN, serviceWorkers, ...more }) };
    },
    async begin(query = "") {
      const it = await here.fresh();
      return { ...it, page: await joined(it.phone, it.address + "/" + query) };
    },
  } as Stage;
  before(async () => {
    here.site = await buildSite("phone/page");
    here.server = await withPort(port => standIn(port, here.site), [port]);
    here.chrome = await startChrome();
  });
  after(async () => {
    await here.chrome?.close();
    await here.server?.close();
  });
  return here;
}
