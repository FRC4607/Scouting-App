// Chrome for the tests: started in the same way everywhere, and one that can be killed and started again like the browser on a phone.
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type BrowserContext, type BrowserContextOptions, type Cookie, type Page } from "playwright-core";

export const startChrome = (): Promise<Browser> => chromium.launch({ channel: "chrome", headless: true });

/** A phone or a laptop of its own, with empty storage. */
export const newDevice = async (chrome: Browser, options: BrowserContextOptions): Promise<BrowserContext> =>
  patient(await chrome.newContext(options));

/**
 * One step may take a minute, and opening a page three. Dozens of browsers can run at the same time here.
 * A slow page is the fault of a busy computer, and not what these tests are about.
 */
function patient(context: BrowserContext): BrowserContext {
  context.setDefaultTimeout(60_000);
  context.setDefaultNavigationTimeout(180_000);
  if (SLOW > 1) context.on("page", page => void slowDown(page).catch(() => {})); // it may be closed already
  return context;
}

/**
 * SLOW=6 makes every page six times as slow. The computers of GitHub are slower than a laptop, and a test that does not wait
 * for what it needs fails only there. This way it fails here as well.
 */
const SLOW = Number(process.env.SLOW ?? 1);

async function slowDown(page: Page): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate: SLOW });
}

/** Notes what goes wrong on a page. A server that is gone or refuses something is part of most tests, so that is left out. */
export function watch(page: Page, problems: string[], isExpected = /Failed to load resource|ERR_|service worker/i): void {
  page.on("pageerror", error => problems.push(error.stack ?? error.message));
  page.on("console", said => {
    if (["error", "warning"].includes(said.type()) && !isExpected.test(said.text())) problems.push(said.text());
  });
}

/* ---------- a Chrome that can be killed ---------- */

/** What an app has on the disk: its database, its service worker, and what the browser knows about both. */
const STORAGE = ["IndexedDB", "Service Worker", "WebStorage"];
const newFolder = () => mkdtempSync(join(tmpdir(), "phone-test-"));

/** It keeps its storage on the disk. */
export class KillableChrome {
  private folders = [newFolder()]; // one for every life
  private context: BrowserContext | null = null;
  private cookies: Cookie[] = [];
  private readonly options: BrowserContextOptions;

  constructor(options: BrowserContextOptions) {
    this.options = options;
  }

  async start(): Promise<BrowserContext> {
    this.context = await chromium.launchPersistentContext(this.folders.at(-1)!, { channel: "chrome", headless: true, ...this.options });
    await this.context.addCookies(this.cookies);
    return patient(this.context);
  }

  /**
   * Gives a function that kills every process at once, as when the battery is pulled or the phone runs out of memory.
   * It is asked for right before the moment that matters: then the kill needs no time, and the process numbers are still ours.
   */
  async aim(): Promise<() => Promise<void>> {
    const context = this.context!, session = await context.browser()!.newBrowserCDPSession();
    this.cookies = await context.cookies(); // Chrome writes a new sign-in to the disk only after half a minute. No test is about that.
    const { processInfo } = await session.send("SystemInfo.getProcessInfo");
    const lasting = processInfo.filter(p => /^(browser|renderer|GPU|.*NetworkService|.*StorageService)$/.test(p.type));
    return async () => {
      const gone = new Promise(ok => context.once("close", ok));
      for (const { id } of lasting) try { process.kill(id, "SIGKILL"); } catch { /* it has ended by itself */ }
      await gone;
      this.takeDisk();
    };
  }

  /**
   * The next life begins with exactly what was on the disk. A copy, because Windows can lock the files of a killed process for minutes.
   * A Chrome that is started on locked files forgets its service worker, and then the app no longer opens without signal.
   */
  private takeDisk(): void {
    const last = join(this.folders.at(-1)!, "Default"), next = newFolder();
    for (const part of STORAGE.filter(part => existsSync(join(last, part))))
      cpSync(join(last, part), join(next, "Default", part), { recursive: true, filter: name => !name.endsWith("LOCK") });
    this.folders.push(next);
  }

  /** Closed by a person, so it has the time to put everything in order. It can be started again. */
  async close(): Promise<void> {
    this.cookies = (await this.context?.cookies().catch(() => null)) ?? this.cookies;
    await this.context?.close().catch(() => {});
    this.context = null;
  }

  async remove(): Promise<void> {
    await this.close();
    for (const folder of this.folders) {
      try {
        rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
      } catch {
        // Windows still has it locked. It lies among the temporary files, so it may stay.
      }
    }
  }
}
