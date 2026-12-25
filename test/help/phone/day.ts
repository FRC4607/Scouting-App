// One random event day: a phone, a server, and everything that can go wrong with both. Beside it stands a model of what must be true.
// The same number always plays the same day, as far as the clocks of the machine allow.
import assert from "node:assert/strict";
import type { Browser, BrowserContext, Page } from "playwright-core";
import { canonical } from "../../../src/shared/text.ts";
import { newDevice } from "../browser.ts";
import { dice, type Dice } from "../dice.ts";
import {
  correcting, photo, PHOTOS, saving, setWeather, START, tapping, throwingAway, weathers, type Act, type Truth,
} from "./chance.ts";
import { matchForm, pitForm } from "./forms.ts";
import type { State } from "./page/main.ts";
import { allSent, openPage, settled } from "./scout.ts";
import type { StandIn, World } from "./server.ts";
import { SCREEN } from "./stage.ts";

const STEPS = 24;
/** Everything goes on quickly, only the storage gets all the time it wants: Chrome can block it for long on a busy machine. */
const FAST = "/?retry=10&longest=40&quiet=200&reply=400&photo=400&silence=600&storage=120000";

export class Day {
  readonly number: number;
  readonly story: string[] = []; // what happened, for a day that went wrong
  readonly seen: Record<string, number> = {}; // how often each thing happened
  private readonly dice: Dice;
  private readonly luck: Dice; // for the weather, so that the number of calls does not change the story
  private readonly server: StandIn;
  private readonly browser: Browser;
  private world!: World;
  private phone!: BrowserContext;
  private address = "";
  private windows: Page[] = [];
  private truths: Truth[] = [];
  private fresh = new Map<string, Set<Page>>(); // by report: the windows that show its draft as it is stored
  private copies = new Map<Page, Set<string>>(); // by window: the drafts it has ever opened
  private lies: string[] = [];
  private matches = 0;
  private teams = 0;

  constructor(number: number, server: StandIn, browser: Browser) {
    this.number = number;
    this.server = server;
    this.browser = browser;
    this.dice = dice(20_270_109 + number);
    this.luck = dice(number * 7919);
  }

  async play(): Promise<void> {
    const host = "day" + this.number;
    this.world = await this.server.world(host);
    this.address = this.server.address(host) + FAST;
    this.phone = await newDevice(this.browser, { ...SCREEN, serviceWorkers: "block" });
    try {
      const page = await openPage(this.phone, this.address);
      await join(page);
      await this.take(page);
      let backup = this.world.backup();
      for (let step = 0; step < STEPS; step++) {
        const what = this.dice.below(100);
        if (what < 14) await this.start();
        else if (what < 62) await this.work();
        else if (what < 67) await this.refresh();
        else if (what < 79) this.changeWeather(this.dice.pick(weathers));
        else if (what < 82) {
          this.tell("a backup is made");
          backup = this.world.backup();
        } else if (what < 86) {
          this.tell("the server is put back from the backup");
          this.world.restore(backup);
        } else if (what < 90) this.loseSomething();
        else if (what < 92) {
          this.tell("all sign-ins are gone");
          this.world.devices.clear();
        } else if (what < 95) await this.publish();
        else if (what < 97) await this.setClock();
        else await this.secondWindow();
        await this.check();
      }
      await this.evening();
    } finally {
      this.world.release();
      await this.phone.close();
    }
  }

  private tell(what: string): void {
    this.story.push(what);
    const kind = what.replace(/[\d:].*/, "").trim();
    this.seen[kind] = (this.seen[kind] ?? 0) + 1;
  }

  /* ---------- the scout ---------- */

  private async start(): Promise<void> {
    const slug = this.dice.chance(35) ? "pit" : "match", page = this.dice.pick(this.windows);
    const robot = () => ({ match: "qm" + ++this.matches, team: "9971", seat: "red1" as const });
    const place = slug === "pit" ? { team: String(9971 + this.teams++) } : robot();
    this.tell("starts " + slug + ": " + canonical(place));
    const id = await page.evaluate(([slug, place]) => window.phone.hands.start(slug, place), [slug, place] as const);
    this.truths.push({ id, slug, draft: START[slug], saved: null, revision: 0 });
    this.shows(page, id);
  }

  /** One thing done to one report, in a window that may be behind, on a phone that may die in the middle. */
  private async work(): Promise<void> {
    if (!this.truths.length) return this.start();
    const truth = this.dice.pick(this.truths), page = this.dice.pick(this.windows);
    if (!truth.draft) return this.act(truth, page, correcting(truth));
    if (!this.fresh.get(truth.id)?.has(page)) {
      if (this.copies.get(page)!.has(truth.id) && this.dice.chance(50)) return this.tapBehind(truth, page);
      await page.evaluate(id => window.phone.hands.open(id), truth.id);
      this.shows(page, truth.id, "only opened");
    }
    const what = this.dice.below(100);
    if (what < 12) return this.tapOnSickPhone(truth, page);
    if (what < 20) return this.act(truth, page, throwingAway(truth));
    if (what < 60) return this.act(truth, page, truth.slug === "pit" ? photo(truth, this.dice) : tapping(truth, this.dice));
    return this.act(truth, page, saving(truth));
  }

  /** When the phone dies in the middle, each of the outcomes is fine, and so is the state before. */
  private async act(truth: Truth, page: Page, { what, work, args = [], outcomes }: Act): Promise<void> {
    const dies = this.dice.chance(22), before = structuredClone(truth);
    this.tell((dies ? "dies while the scout " : "") + what);
    const done = page.evaluate(work, [truth.id, ...args]).catch(e => { if (!dies) throw e; });
    if (dies) {
      await new Promise(ok => setTimeout(ok, this.dice.below(9)));
      await this.die(page);
    }
    await done;

    const now = await this.windows[0]!.evaluate(id => window.phone.hands.stored(id), truth.id);
    const allowed = [...(dies ? [before] : []), ...(outcomes ?? [now])].map(state => plain(state));
    const fits = dies ? allowed.includes(plain(now)) : allowed.at(-1) === plain(now);
    if (outcomes) assert.ok(fits, "after '" + what + "' the phone has " + plain(now) + ", allowed is " + allowed.join(" or "));
    else this.checkPhotos(before, now);
    Object.assign(truth, now);

    if (!dies) this.shows(page, truth.id);
    if (!truth.draft || (dies && plain(now) !== plain(before))) this.fresh.delete(truth.id); // whatever a window still shows is old now
    if (!truth.draft && !truth.saved) this.truths.splice(this.truths.indexOf(truth), 1);
  }

  /** A new photo has an id that only the phone knows. Everything else is as it was. */
  private checkPhotos(before: State, now: State): void {
    const [old, ids] = [before, now].map(state => PHOTOS.flatMap(q => (state.draft![q] ?? []) as string[])) as [string[], string[]];
    assert.ok(old.every(id => ids.includes(id)) && ids.length - old.length <= 1, "one photo more, or none");
  }

  /** A window that shows an old copy must be told, and must change nothing. */
  private async tapBehind(truth: Truth, page: Page): Promise<void> {
    this.tell("taps in a window that is behind");
    const told = await page.evaluate(id => window.phone.hands.tap(id, "q_height", 99).then(() => "", (e: Error) => e.message), truth.id);
    assert.match(told, /changed in another window|already closed/);
  }

  /** The storage refuses at the last moment. The scout is told, and nothing has changed. */
  private async tapOnSickPhone(truth: Truth, page: Page): Promise<void> {
    this.tell("the storage refuses to write");
    const told = await page.evaluate(async ([id, saves]) => {
      const { hands } = window.phone, real = IDBTransaction.prototype.commit, copy = structuredClone(hands.copies.get(id)!);
      IDBTransaction.prototype.commit = function () { this.abort(); };
      try {
        return await (saves ? hands.save(id) : hands.tap(id, "q_height", 98)).then(() => "", (e: Error) => e.message);
      } finally {
        IDBTransaction.prototype.commit = real;
        hands.copies.set(id, copy); // the screen goes on with what is stored
      }
    }, [truth.id, this.dice.chance(50)] as const);
    assert.match(told, /Not stored/);
  }

  /* ---------- the phone ---------- */

  /** A page that was opened. Whatever it shows as sent, the server must have had exactly that before. */
  private async take(page: Page): Promise<void> {
    this.windows.push(page);
    this.copies.set(page, new Set());
    page.on("pageerror", e => this.lies.push("error in the page: " + e.message));
    page.on("console", message => {
      const text = message.text(), [what, ...ids] = text.split("|");
      const unknown = what === "claims" ? ids.filter(id => !this.world.had.has(id)) : [];
      this.lies.push(...unknown.map(id => "shown as sent, but the server never had it: " + id));
      // On a sick phone the pass in the background cannot read or write either. It says so in the console and tries again.
      const isExpected = /Failed to load resource|storage of this phone did not/.test(text);
      if (message.type() === "error" && !isExpected) this.lies.push("console: " + text);
    });
    await page.evaluate(() => window.phone.hands.claim());
  }

  /** The window has the stored draft. Unless it has only opened it, it is the only one. */
  private shows(page: Page, id: string, how?: "only opened"): void {
    const others = (how && this.fresh.get(id)) ?? [];
    this.fresh.set(id, new Set([...others, page]));
    this.copies.get(page)!.add(id);
  }
  private forgetCopies(page: Page): void {
    this.copies.get(page)!.clear();
    for (const windows of this.fresh.values()) windows.delete(page);
  }

  private async close(page: Page): Promise<void> {
    this.windows.splice(this.windows.indexOf(page), 1);
    this.forgetCopies(page);
    this.copies.delete(page);
    await page.close();
  }
  private async loadAgain(page: Page): Promise<void> {
    this.forgetCopies(page);
    await page.reload();
    await settled(page);
    await page.evaluate(() => window.phone.hands.claim());
  }

  /** The page is gone in the middle of whatever it does. For a browser that is killed as a whole see kill.test.ts. */
  private async die(page: Page): Promise<void> {
    if (this.dice.chance(85)) return this.loadAgain(page);
    await this.close(page);
    if (!this.windows.length) await this.take(await openPage(this.phone, this.address));
    // What a closed window has begun can still arrive. The model needs to know when that is over, and it can take Chrome seconds.
    await this.windows[0]!.evaluate(left => window.phone.hands.windowsLeft(left), this.windows.length);
  }

  private async refresh(): Promise<void> {
    this.tell("every window is loaded again");
    for (const page of this.windows) await this.loadAgain(page);
  }

  private async secondWindow(): Promise<void> {
    if (this.windows.length > 1) {
      this.tell("a window is closed");
      return this.close(this.dice.pick(this.windows));
    }
    this.tell("a second window is opened");
    await this.take(await openPage(this.phone, this.address));
  }

  private async setClock(): Promise<void> {
    const year = 2019 + this.dice.below(16);
    this.tell("the clock jumps: " + year);
    for (const page of this.windows) await page.clock.setFixedTime(new Date(year + "-03-01T12:00:00Z"));
  }

  /* ---------- the server ---------- */

  private changeWeather(name: string): void {
    this.tell("the weather is " + name);
    setWeather(this.world, name, this.luck);
  }

  private loseSomething(): void {
    this.tell("the server loses something");
    const { photos, reports } = this.world, from: Map<string, unknown> = this.dice.chance(60) ? photos : reports;
    if (from.size) from.delete(this.dice.pick([...from.keys()]));
  }

  private async publish(): Promise<void> {
    const isStrange = this.dice.chance(40), slug = this.dice.pick(["match", "pit"]);
    this.tell(isStrange ? "a form with an unknown widget goes live" : "a new form goes live");
    const form = structuredClone(slug === "match" ? matchForm : pitForm);
    form.title += " " + this.dice.below(1000);
    if (isStrange) form.pages[0]!.items.push({ id: "q_time", type: "timer", label: "Time", width: "full", set: {} });
    await this.world.publish(slug, form);
  }

  /* ---------- what must be true ---------- */

  /** Every open window shows exactly what the model says, and nothing was ever wrongly shown as sent. */
  private async check(): Promise<void> {
    const wanted = this.truths.map(plain).sort();
    for (const page of this.windows) {
      const read = async () => (await page.evaluate(() => window.phone.hands.states())).map(plain).sort();
      let shown = await read();
      for (let tries = 0; tries < 200 && canonical(shown) !== canonical(wanted); tries++) shown = await read(); // news needs a moment
      assert.deepEqual(shown, wanted, "the phone shows what the scout did");
    }
    assert.deepEqual(this.lies, []);
  }

  /** The signal is back, and one window is open. Everything arrives, once. */
  private async evening(): Promise<void> {
    this.tell("evening");
    this.changeWeather("fine");
    for (const page of this.windows.slice(1)) await this.close(page);
    const page = this.windows[0]!;
    await this.loadAgain(page);
    await join(page);
    await allSent(page);

    const { reports, photos, aside } = this.world, saved = this.truths.filter(truth => truth.saved);
    assert.deepEqual([...reports.keys()].sort(), saved.map(truth => truth.id).sort(), "every saved report is there once, and no draft");
    for (const { id, saved: answers, revision } of saved) {
      const { report } = reports.get(id)!, ids = PHOTOS.flatMap(q => (answers![q] ?? []) as string[]);
      assert.deepEqual([report.revision, report.answers], [revision, answers], "the last save counts");
      for (const photo of ids) assert.equal(photos.get(photo)?.report, id, "every photo is there");
    }
    assert.deepEqual(aside, []);
    const states = await page.evaluate(() => window.phone.kept.value.map(k => [k.id, k.state, k.trouble]));
    assert.deepEqual(states.sort(), this.truths.map(truth => [truth.id, truth.draft ? "draft" : "sent", null]).sort());
    await this.check();
    if (this.dice.chance(30)) await this.night(page);
  }

  /** The event is over and backed up. The phone forgets what is sent, and nothing else. */
  private async night(page: Page): Promise<void> {
    this.tell("the event is over");
    const DAY = 86_400_000, onServer = this.world.reports.size, event = { ...this.world.event!, key: "2027next" };
    Object.assign(this.world, { ahead: 5 * DAY, backedUpAt: new Date(Date.now() + 4 * DAY).toISOString(), event });
    await allSent(page);
    await allSent(page);
    this.truths = this.truths.filter(truth => truth.draft);
    await this.check();
    assert.equal(this.world.reports.size, onServer);
  }
}

/** This phone waits less than half a second for an answer. On a busy machine that can be too short, and then the scout taps once more. */
const join = (page: Page): Promise<void> => page.evaluate(async () => {
  for (let tries = 0; ; tries++) try {
    return await window.phone.join("DEMO-DEMO", "Avery");
  } catch (e) {
    if (tries === 50) throw e;
  }
});

/** Only what the phone knows as well, as text that can be compared. */
const plain = ({ id, draft, saved, revision }: State): string => canonical({ id, draft, saved, revision });
