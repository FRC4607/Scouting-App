// A made-up server for the tests of deploy.sh: a folder with deploy.sh in it, and stand-ins for docker, git and what else it calls.
// The real docker and the real git are never touched.
import { spawn } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempFolder } from "../app.ts";

const IS_WINDOWS = process.platform === "win32";
/** Windows has a bash of its own that starts a virtual machine. The right one comes with git. */
const TOOLS = IS_WINDOWS ? "C:/Program Files/Git/usr/bin" : "/usr/bin";
const BASH = IS_WINDOWS ? TOOLS + "/bash.exe" : "bash";
/** For the option "skip" of a test. */
export const noBash = IS_WINDOWS && !existsSync(BASH) && "needs Git for Windows";

type Mood = "good" | "sick" | "misplaced"; // see stand-in.sh
export interface Trouble {
  at: number;
  how: "error" | "half" | "done" | "HUP" | "INT" | "TERM"; // see stand-in.sh
  always?: boolean; // from this call on
}
interface Run {
  code: number | null; // null when a signal ended it
  said: string;
  calls: string[]; // of docker and git, each with its number
}

const SETTINGS = "name: scouting\nservices:\n  app:\n    environment:\n      DB_PASSWORD: geheim\n      PUBLIC_URL: https://scouting.test";
const NO_SETTINGS = ["DB_PASSWORD", "TZ"].map(name => "required variable " + name + " is missing a value: Set " + name + " in .env").join("\n");

export class Server {
  readonly home = tempFolder(); // holds everything
  readonly folder = join(this.home, "scouting"); // the folder with deploy.sh in it
  readonly world = join(this.home, "world"); // what docker and git know

  constructor() {
    for (const name of ["scouting", "bin", "tmp"]) mkdirSync(join(this.home, name));
    for (const name of ["images", "tags", "containers", "volumes", "git"]) mkdirSync(join(this.world, name), { recursive: true });
    for (const name of ["compose.yaml", "deploy.sh"]) copyFileSync(name, join(this.folder, name));
    for (const name of ["docker", "git"]) this.program(name, readFileSync(join(import.meta.dirname, "stand-in.sh"), "utf8"));
    this.program("flock", '#!/bin/bash\n[ ! -e "$WORLD/locked" ]\n');
    this.program("sleep", "#!/bin/bash\n");
    this.setFree(40);
    this.set("settings", SETTINGS);
    this.set("no-settings", NO_SETTINGS);
    this.set("parts", "app\ndb");
    this.set("has-data", "f");
    this.set("reachable", "");
    this.set("unknown", "");
  }

  private program(name: string, code: string): void {
    const file = join(this.home, "bin", name);
    writeFileSync(file, code);
    chmodSync(file, 0o755);
  }
  set(name: string, content: string): void {
    writeFileSync(join(this.world, name), content + "\n");
  }
  remove(name: string): void {
    rmSync(join(this.world, name));
  }
  get(name: string): string | null {
    const file = join(this.world, name);
    return existsSync(file) ? readFileSync(file, "utf8").trim() : null;
  }
  setFree(gigabytes: number): void {
    this.program("df", "#!/bin/bash\necho Filesystem 1024-blocks Used Available Capacity Mounted\necho disk 1 1 " + gigabytes * 1e6 + " 1% /\n");
  }

  /** Releases that were put here before, the oldest first. The last one is running and has data. */
  history(...names: string[]): this {
    for (const name of names) this.set("images/" + name, "release=" + name + " commit=commit-of-" + name + " mood=good");
    const [current, before] = names.toReversed();
    this.set("tags/current", current!);
    if (before) this.set("tags/before", before);
    this.set("containers/app", current + " healthy");
    this.set("containers/db", "running healthy");
    this.set("has-data", "t");
    return this;
  }

  /** A git tag. more are files that differ from those in the folder. */
  tag(name: string, mood: Mood = "good", more: Record<string, string> = {}): this {
    const files = join(this.world, "git", name);
    mkdirSync(files);
    for (const file of ["compose.yaml", "deploy.sh"]) copyFileSync(join(this.folder, file), join(files, file));
    for (const [file, content] of Object.entries({ Dockerfile: "FROM scratch", mood, ...more })) writeFileSync(join(files, file), content + "\n");
    return this;
  }

  /** Runs deploy.sh like in a terminal. */
  async deploy(wish: string | null, trouble?: Trouble): Promise<Run> {
    this.set("trouble", trouble ? trouble.at + (trouble.always ? "+ " : " ") + trouble.how : "0 nothing");
    this.set("count", "0");
    this.set("calls", "");
    const env = {
      PATH: [join(this.home, "bin"), TOOLS, "/bin"].join(IS_WINDOWS ? ";" : ":"),
      WORLD: this.world.replaceAll("\\", "/"), TMPDIR: join(this.home, "tmp").replaceAll("\\", "/"), SystemRoot: process.env.SystemRoot,
    } as unknown as NodeJS.ProcessEnv;
    const launch = 'echo $$ > "$WORLD/group"; exec bash "$0" "$@" 2>&1';
    const child = spawn(BASH, ["-c", launch, "./scouting/deploy.sh", ...(wish === null ? [] : [wish])], {
      cwd: this.home, env, detached: !IS_WINDOWS, windowsHide: true, // a process group of its own, as in a terminal
    });
    let said = "";
    child.stdout.on("data", text => { said += text; });
    const code = await new Promise<number | null>(done => child.on("close", done));
    return { code, said, calls: this.get("calls")!.split("\n") };
  }

  /** What a person would find on this server now. */
  look() {
    const release = (image: string | null | undefined) => (image ? /release=(\S+)/.exec(this.get("images/" + image)!)![1]! : null);
    const [image, health] = this.get("containers/app")?.split(" ") ?? [];
    return {
      runs: release(image), health: health ?? null,
      current: release(this.get("tags/current")), before: release(this.get("tags/before")),
      leftovers: [...["tags/next", "containers/next"].filter(name => this.get(name) !== null), ...readdirSync(join(this.home, "tmp"))],
    };
  }
  /** The names of the dumps deploy.sh made. */
  dumps(): string[] {
    const folder = join(this.folder, "data");
    return existsSync(folder) ? readdirSync(folder).filter(name => name !== "deploy.log") : [];
  }
  dump(name: string): string {
    return readFileSync(join(this.folder, "data", name), "utf8");
  }
}
