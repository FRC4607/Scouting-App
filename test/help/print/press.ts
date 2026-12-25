// The screen for printed sheets in real Chrome, on a phone that has joined. Only the server is a stand-in, as for the tests of the phone.
import type { Page } from "playwright-core";
import type { EventInfo, FormDoc, LookDoc } from "../../../src/shared/types.ts";
import { watch } from "../browser.ts";
import { joined, settled as phoneIsReady } from "../phone/scout.ts";
import type { World } from "../phone/server.ts";
import { stage } from "../phone/stage.ts";

interface Wanted {
  event?: EventInfo | null;
  look?: LookDoc;
  width?: number;
  height?: number;
  scale?: number; // dots of the screen for one px, as when Windows shows everything larger
}

/** Call it once at the top of a test file, with a port nobody else uses. */
export function press(port: number) {
  const here = stage(port), problems: string[] = [];
  return {
    /** What went wrong on any page so far. */
    problems,
    /** Opens the screen for this form, on a phone that has just joined. */
    async open(doc: FormDoc, { event, look, width = 390, height = 844, scale = 1 }: Wanted = {}): Promise<{ page: Page; world: World }> {
      const { world, address, phone } = await here.fresh({ viewport: { width, height }, deviceScaleFactor: scale });
      await world.publish("form", doc);
      if (event !== undefined) world.event = event;
      if (look) await world.publish("look", look);
      phone.on("page", page => watch(page, problems));
      const page = await joined(phone, address + "/print/form");
      await page.reload(); // or the app goes on with what a new phone needs to work without signal
      await phoneIsReady(page);
      await page.waitForSelector(".papers", { state: "attached" });
      await settled(page);
      return { page, world };
    },
  };
}

/** The fonts are there, and everything was measured and drawn again with them. */
export const settled = (page: Page): Promise<void> => page.evaluate(async () => {
  await document.fonts.ready;
  for (let n = 0; n < 3; n++) await new Promise(requestAnimationFrame);
});

/** Presses a button and waits until everything is drawn again. */
export async function choose(page: Page, button: string | RegExp): Promise<void> {
  await page.getByRole("button", { name: button, exact: true }).click();
  await settled(page);
}
