// Commands for the terminal of the server: node src/server/cli.ts <command>
import { existsSync, readFileSync } from "node:fs";
import type { Publish } from "../shared/api.ts";
import type { Reworded } from "../shared/changes.ts";
import { readFormFile } from "../shared/formfile.ts";
import { count, list } from "../shared/text.ts";
import { runBackup, type BackupParts } from "./backup/backup.ts";
import { runProgram } from "./backup/dumps.ts";
import { restore } from "./backup/restore.ts";
import { readConfig, readEnvironment, type Config } from "./config.ts";
import { designBy, designFile } from "./db/designs.ts";
import { chooseEvent } from "./db/events.ts";
import type { Db } from "./db/open.ts";
import { inviteLink } from "./db/people.ts";
import { publish, tryPublish } from "./db/publish.ts";
import { countReports } from "./db/reports.ts";
import { writeLog } from "./db/settings.ts";
import { updateViews, viewProblem } from "./db/views.ts";
import { isSentence, logProblem } from "./errors.ts";
import { openDatabase, prepareDatabase } from "./start.ts";
import { BLUE_ALLIANCE, loadEvent, type Tba } from "./tba.ts";

const HELP = `Commands:
  admin <name>                    prints a personal link that makes one phone or laptop an admin device
  publish <slug> <file> [--same]  publishes a form, a result screen or a look, also from a file that the editor has saved;
                                  --same says that new words still mean the same
  form <slug>                     prints the live form, to be saved in a file and changed
  event <key>                     loads an event from The Blue Alliance and makes it the active one, for example 2027ilch
  backup                          saves everything now
  restore <file>                  puts a backup back`;

const WHO = "Command line"; // stands in the log where a name stands otherwise

export interface CommandParts {
  db: Db;
  config: Config;
  run: BackupParts["run"];
  tba: Tba;
  print(text: string): void;
}

/** Throws an Error with a sentence when it cannot be done. */
export async function runCommand([command, ...rest]: string[], parts: CommandParts): Promise<void> {
  const words = rest.filter(word => !word.startsWith("--")), same = rest.includes("--same");
  const need = (n: number, what: string) => words[n] ?? fail("Say " + what + ".\n" + HELP);
  if (command === "admin") return makeAdmin(parts, need(0, "for whom the link is"));
  if (command === "form") return printForm(parts, need(0, "which form"));
  if (command === "publish") return publishFile(parts, need(0, "which form"), need(1, "which file"), same);
  if (command === "event") return changeEvent(parts, need(0, "which event").toLowerCase());
  if (command === "backup") return saveNow(parts);
  if (command === "restore") return putBack(parts, need(0, "which file"));
  fail(HELP);
}

function fail(sentence: string): never {
  throw new Error(sentence);
}

async function makeAdmin({ db, config, print }: CommandParts, name: string): Promise<void> {
  print(await inviteLink(db, config.publicUrl, name));
  print("It works once, for three days.");
}

/** Plain letters only, because some terminals on Windows would spoil all others on the way into a file. */
async function printForm({ db, print }: CommandParts, slug: string): Promise<void> {
  const file = (await designFile(db, slug)) ?? fail("There is no form called " + slug + ".");
  const code = (letter: string) => "\\u" + letter.charCodeAt(0).toString(16).padStart(4, "0");
  print(JSON.stringify(file.doc, null, 2).replace(/[^\x00-\x7f]/g, code));
}

/** A file from the editor also says which form it is and which version it was made from. */
async function publishFile({ db, print }: CommandParts, slug: string, file: string, same: boolean): Promise<void> {
  if (!existsSync(file)) fail("There is no file " + file + ".");
  const read = readFormFile(readFileSync(file)), live = (await designBy(db, "slug", slug))?.live ?? null;
  if (live && read.slug && read.slug !== slug) fail("This is the file of another form, called " + read.slug + ".");
  const wish: Publish = { doc: read.doc, base: read.base ?? live, same: [], note: "From a file" };
  const { stops, asks, changes } = await tryPublish(db, slug, wish);
  if (stops.length) fail("Nothing was published:\n" + stops.map(stop => "  " + stop).join("\n"));
  if (asks.length && !same) fail(newWords(asks));

  const version = await publish(db, slug, { ...wish, same: asks }, WHO);
  await updateViews(db);
  for (const { what, about, data } of changes) print("  " + what + ": " + about + ". " + data);
  print(slug + " version " + version.number + " is live.");
  const waits = await viewProblem(db);
  if (waits) print(waits);
}

function newWords(asks: Reworded[]): string {
  const lines = asks.map(a => "  " + a.was + " is now " + a.now + " (" + count(a.answers, "answer") + ")");
  return ["Nothing was published yet. These words are new:", ...lines,
    "If all of them still mean the same, run it again with --same. If not, give the question a new id."].join("\n");
}

async function changeEvent({ db, tba, print }: CommandParts, key: string): Promise<void> {
  await loadEvent(db, tba, key);
  await chooseEvent(db, key);
  await writeLog(db, WHO, "Loaded the event " + key);
  print(key + " is loaded and active.");
}

function savingParts({ db, config, run }: CommandParts): BackupParts {
  if (config.dev || !config.database) return fail("Development has no backup.");
  return { db, address: config.database, data: config.data, second: config.backup, run };
}

async function saveNow(parts: CommandParts): Promise<void> {
  const { problem } = await runBackup(savingParts(parts));
  if (problem) fail(problem);
  parts.print("Saved, here and on the second machine.");
}

async function putBack(parts: CommandParts, file: string): Promise<void> {
  const { print, db } = parts, { before, photosBack, photosMissing, peopleFromBackup, lost } = await restore(savingParts(parts), file);
  const reports = await countReports(db), until = reports.last?.slice(0, 16).replace("T", " ");
  // So that whoever took the wrong file notices it.
  print("The backup is back. It has " + count(reports.count, "report") + (until ? ", the last one from " + until + " UTC." : "."));
  print(photosBack + " photos came from the second machine. " + photosMissing + " are missing. Phones that have them will be asked.");
  if (peopleFromBackup) print("Look at the devices in Setup. Whoever was removed after this backup was made is there again.");
  const made = [...(lost.fixes ? [count(lost.fixes, "correction")] : []), ...(lost.edits ? [count(lost.edits, "change") + " in the editor"] : [])];
  if (made.length) print("It does not have " + list(made) + " that came after it. No phone brings them back, so make them again.");
  if (before) print("What was here before is in " + before + ". Restore that file to undo this.");
}

if (import.meta.main) {
  const dev = process.argv.includes("--dev"), words = process.argv.slice(2).filter(word => word !== "--dev");
  let opened: Db | null = null;
  try {
    if (!words.length) fail(HELP);
    const config = readConfig(readEnvironment(), dev), db = (opened = await openDatabase(config, "scouting command"));
    if (words[0] !== "restore") await prepareDatabase(db, config); // a restore must also work when there is nothing yet
    const tba = { base: BLUE_ALLIANCE, key: config.tbaKey };
    await runCommand(words, { db, config, run: runProgram, tba, print: text => console.log(text) });
  } catch (e) {
    if (isSentence(e)) console.error(e.message);
    else logProblem("The command failed", e);
    if (isSentence(e) && e.cause) logProblem("Because of this", e.cause);
    process.exitCode = 1;
  } finally {
    await opened?.close();
  }
}
