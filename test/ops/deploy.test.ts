// deploy.sh, on a made-up server where docker and git can fail at every step. See test/help/ops.
import assert from "node:assert/strict";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { noBash, Server, type Trouble } from "../help/ops/server.ts";

const IS_WINDOWS = process.platform === "win32";
/**
 * For tests that try everything at every single step. One run starts a hundred small programs. Linux needs a moment for that and Windows
 * some seconds, so there they only run when EVERY_STEP is set. The checks on every push run on Linux.
 */
const EVERY_STEP = { skip: IS_WINDOWS && !process.env.EVERY_STEP && "takes many minutes on Windows, set EVERY_STEP to run it" };

const lastLines = (said: string, n = 1) => said.trim().split("\n").slice(-n).join("\n");
const callsLike = (calls: string[], words: RegExp) => calls.filter(call => words.test(call));
const UP_APP = / up .* app$/, UP_NEXT = / up .* next$/;

/** Runs all of them, as many at the same time as this computer can, and then says everything that went wrong. */
async function forAll<T>(things: T[], work: (thing: T) => Promise<void>): Promise<void> {
  const waiting = [...things], faults: string[] = [];
  const worker = async () => {
    for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) await work(next).catch(e => faults.push(String(e)));
  };
  await Promise.all(Array.from({ length: availableParallelism() }, worker));
  assert.equal(faults.length, 0, faults.join("\n\n"));
}

describe("deploy.sh", { concurrency: true, skip: noBash }, () => {

  /* ---------- when all goes well ---------- */

  test("a first setup and a second release", async () => {
    const server = new Server().tag("2027.1").tag("2027.2");
    const first = await server.deploy("2027.1");
    assert.equal(first.code, 0, first.said);
    assert.deepEqual(server.look(), { runs: "2027.1", health: "healthy", current: "2027.1", before: null, leftovers: [] });
    assert.deepEqual(server.dumps(), [], "a new server has nothing to save");
    assert.match(first.said, /^Building 2027\.1 from its git tag\..*\nGetting and starting the database\.\nTrying 2027\.1\.\n/);
    assert.equal(lastLines(first.said, 2), "2027.1 is running.\nhttps://scouting.test answers.");

    server.set("has-data", "t");
    const second = await server.deploy("2027.2");
    assert.equal(second.code, 0, second.said);
    assert.deepEqual(server.look(), { runs: "2027.2", health: "healthy", current: "2027.2", before: "2027.1", leftovers: [] });
    assert.match(server.dumps().join(), /^\d{4}-\d\d-\d\d-\d{4}-before-2027\.2\.dump$/);
    assert.equal(server.dump(server.dumps()[0]!), "PGDMP and all the data");
    const steps = [/docker build /, /pg_dump /, UP_NEXT, /rm --stop --force next/, UP_APP];
    const order = steps.map(words => second.calls.findIndex(call => words.test(call)));
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
    assert.equal(lastLines(second.said, 3),
      "2027.2 is running.\nThe release before is 2027.1. To return to it: ./deploy.sh --back\nhttps://scouting.test answers.");
    assert.equal(server.get("unknown"), "");
  });

  test("the way back, and forth again", async () => {
    const server = new Server().history("2027.1", "2027.2").tag("2027.2"), back = await server.deploy("--back");
    assert.equal(back.code, 0, back.said);
    assert.equal(server.look().runs, "2027.1");
    assert.deepEqual(callsLike(back.calls, /build|pg_dump| git /), [], "it needs no network and does not wait for a backup");

    const twice = await server.deploy("--back");
    assert.equal(twice.code, 1);
    assert.match(twice.said, /^There is no release before this one here\./, "whoever presses twice does not get the bad release again");
    assert.equal(server.look().runs, "2027.1");

    assert.equal((await server.deploy("2027.2")).code, 0);
    assert.deepEqual(server.look(), { runs: "2027.2", health: "healthy", current: "2027.2", before: "2027.1", leftovers: [] });
  });

  test("the same release again takes the new settings and keeps the way back", async () => {
    const server = new Server().history("2027.1", "2027.2").tag("2027.2"), { code, said, calls } = await server.deploy("2027.2");
    assert.equal(code, 0, said);
    assert.equal(callsLike(calls, UP_APP).length, 1, "the container is made again, so it gets the new .env");
    assert.deepEqual(server.look(), { runs: "2027.2", health: "healthy", current: "2027.2", before: "2027.1", leftovers: [] });
  });

  test("without a name it says what is running and changes nothing", async () => {
    const server = new Server().history("2027.1", "2027.2"), { code, said, calls } = await server.deploy(null);
    assert.deepEqual([code, said], [0, "2027.2 is running.\nThe release before is 2027.1. To return to it: ./deploy.sh --back\n"]);
    assert.deepEqual(callsLike(calls, /up |tag |rm |build/), []);
    assert.equal((await new Server().deploy(null)).said, "No release is running.\n");
  });

  test("a database that does not run gets the settings from .env, and so does a proxy, when there is one", async () => {
    const server = new Server().history("2027.1").tag("2027.2");
    server.remove("containers/db");
    server.set("parts", "proxy\napp\ndb");
    const { code, said, calls } = await server.deploy("2027.2"), at = (words: RegExp) => calls.findIndex(call => words.test(call));
    assert.equal(code, 0, said);
    assert.deepEqual(callsLike(calls, / up .* (db|proxy)$/).map(call => call.replace(/^\d+ /, "")), [
      "docker compose up --detach --wait db", "docker compose up --detach --no-deps proxy",
    ], "without --no-recreate, or a new port or address would never be used");
    assert.ok(at(/ up .* db$/) < at(UP_NEXT) && at(UP_APP) < at(/ up .* proxy$/));
    assert.doesNotMatch(said, /proxy/);

    server.set("parts", "app\ndb");
    assert.deepEqual(callsLike((await server.deploy("2027.2")).calls, / up .* (db|proxy)$/), []);
  });

  test("a proxy that does not start is told and takes nothing down", async () => {
    const withProxy = () => {
      const server = new Server().history("2027.1").tag("2027.2");
      server.set("parts", "app\ndb\nproxy");
      return server;
    };
    const { calls } = await withProxy().deploy("2027.2"), at = calls.findIndex(call => / up .* proxy$/.test(call)) + 1;
    const { code, said } = await withProxy().deploy("2027.2", { at, how: "error" });
    assert.equal(code, 0);
    assert.match(said, /\nThe proxy did not start\. The reason stands at the end of data\/deploy\.log\.\n2027\.2 is running\.\n/);
  });

  test("only what git has under the tag gets into the image", async () => {
    const server = new Server().history("2027.1").tag("2027.2", "good", { "package.json": "{}" });
    for (const name of [".env", "notes.txt", "Dockerfile"]) writeFileSync(join(server.folder, name), "PASSWORD=geheim");
    assert.equal((await server.deploy("2027.2")).code, 0);
    assert.equal(server.get("built"), "Dockerfile compose.yaml deploy.sh mood package.json");
  });

  /* ---------- when the release is bad ---------- */

  test("a release that does not get healthy never takes the place of the running one", async () => {
    const server = new Server().history("2027.1", "2027.2").tag("2027.3", "sick"), { code, said, calls } = await server.deploy("2027.3");
    assert.equal(code, 1);
    assert.deepEqual(callsLike(calls, UP_APP), []);
    assert.deepEqual(server.look(), { runs: "2027.2", health: "healthy", current: "2027.2", before: "2027.1", leftovers: [] });
    assert.match(said, /\n {2}These are the last words of next\.\n2027\.3 does not get healthy\. 2027\.2 goes on running\.\n$/);
  });

  test("a release that fails only in its place is taken back by itself, and neither data nor passwords are touched", async () => {
    const server = new Server().history("2027.1", "2027.2").tag("2027.3", "misplaced");
    const { code, said, calls } = await server.deploy("2027.3");
    assert.equal(code, 1);
    assert.deepEqual(server.look(), { runs: "2027.2", health: "healthy", current: "2027.2", before: "2027.1", leftovers: [] });
    assert.match(said, /\n {2}These are the last words of app\.\n2027\.3 does not get healthy in its place\. Going back to 2027\.2\.\n/);
    assert.equal(lastLines(said), "2027.2 is running again. Everything that was sent is still there.");

    assert.deepEqual(callsLike(calls, / down|volume rm|prune.*volume| -v/), []);
    assert.deepEqual(callsLike(calls, / up .* db$/), [], "a database that runs is left alone");
    assert.doesNotMatch(said + readFileSync(join(server.folder, "data/deploy.log"), "utf8"), /geheim/);
  });

  test("on a new server a bad release leaves nothing behind, and the next one works", async () => {
    const server = new Server().tag("2027.1", "misplaced").tag("2027.2");
    const { code, said } = await server.deploy("2027.1");
    assert.deepEqual([code, lastLines(said)], [1, "2027.1 does not get healthy in its place. No release is running yet."]);
    assert.deepEqual(server.look(), { runs: null, health: null, current: null, before: null, leftovers: [] });
    assert.equal((await server.deploy("2027.2")).code, 0);
    assert.deepEqual(server.look(), { runs: "2027.2", health: "healthy", current: "2027.2", before: null, leftovers: [] });
  });

  /* ---------- when something else goes wrong ---------- */

  /** What deploy.sh does, on a server where 2027.2 runs and 2027.1 was before it. */
  const JOBS = [
    { job: "a good release", wish: "2027.3", mood: "good", good: { runs: "2027.3", before: "2027.2" } },
    { job: "a bad release", wish: "2027.3", mood: "misplaced", good: { runs: "2027.2", before: "2027.1" } },
    { job: "the way back", wish: "--back", mood: "good", good: { runs: "2027.1", before: "2027.1" } },
  ] as const;
  const OLD = { runs: "2027.2", before: "2027.1" };
  const serverFor = (mood: "good" | "misplaced") => new Server().history("2027.1", "2027.2").tag("2027.3", mood);

  for (const { job, wish, mood, good } of JOBS) {
    test("whatever fails at whichever step of " + job + ", a healthy release runs at the end, and the last words say which", EVERY_STEP, async () => {
      const { calls } = await serverFor(mood).deploy(wish), troubles: Trouble[] = [];
      for (const [n, call] of calls.entries()) {
        for (const how of ["error", "done"] as const) troubles.push({ at: n + 1, how });
        if (/ up .* (app|next)$/.test(call)) troubles.push({ at: n + 1, how: "half" });
      }
      assert.ok(calls.length > 15, String(calls.length));
      await forAll(troubles, async trouble => {
        const server = serverFor(mood), { code, said, calls } = await server.deploy(wish, trouble), call = calls[trouble.at - 1]!;
        const { runs, health, current, before, leftovers } = server.look(), isDone = code === 0, what = [job, trouble.how, call, said].join("\n");
        assert.deepEqual([health, current], ["healthy", runs], "the same one must run after the server was started again\n" + what);
        assert.deepEqual({ runs, before }, isDone ? good : OLD, what);
        if (mood === "misplaced") assert.ok(!isDone, what);

        if (isDone) assert.match(said, new RegExp("^" + runs + " is running\\.$", "m"), what);
        else if (/Switching/.test(said)) assert.match(lastLines(said), /2027\.2 goes on running\.$|^2027\.2 is running again\./, what);
        else assert.match(lastLines(said), /^(Docker does not answer|The settings are not complete)\. |^\S.*(\.|: git .+)$/, what);
        assert.doesNotMatch(said, /geheim/, what);

        const dumps = server.dumps();
        if (isDone && wish !== "--back") assert.equal(dumps.length, 1, "no new release without a dump\n" + what);
        assert.ok(dumps.every(name => name.endsWith("-before-2027.3.dump") && server.dump(name) === "PGDMP and all the data"), what);
        // When the cleaning itself fails, the next run cleans up.
        if (!/rm --stop --force next|image rm scouting:next/.test(call)) assert.deepEqual(leftovers, [], what);
        assert.equal(server.get("unknown"), "", what);
      });
    });

    test("Ctrl+C, a stop or a lost connection at whichever step of " + job + " leave a healthy release running", EVERY_STEP, async () => {
      const { calls } = await serverFor(mood).deploy(wish);
      const switching = calls.findIndex(call => / tag \S+ scouting:before$/.test(call)) + 1;
      const troubles = calls.flatMap((_, n) => (["HUP", "INT", "TERM"] as const).map((how): Trouble => ({ at: n + 1, how })));
      await forAll(troubles, async trouble => {
        const server = serverFor(mood), { code, said, calls } = await server.deploy(wish, trouble);
        const { runs, health, current, before, leftovers } = server.look(), what = [job, trouble.how, calls[trouble.at - 1], code, said].join("\n");
        assert.deepEqual([health, current, leftovers], ["healthy", runs, []], what);
        const isTooLate = trouble.at >= switching; // from here on it goes through to its end
        assert.deepEqual({ runs, before }, isTooLate ? good : OLD, what);
      });
    });
  }

  test("when Docker stops answering for good, it never says that all is well", EVERY_STEP, async () => {
    const { calls } = await serverFor("good").deploy("2027.3"), start = calls.findIndex(call => UP_APP.test(call)) + 1;
    await forAll([...calls.keys()], async n => {
      const server = serverFor("good"), { code, said } = await server.deploy("2027.3", { at: n + 1, how: "error", always: true });
      const { runs } = server.look();
      assert.equal(runs, n + 1 <= start ? "2027.2" : "2027.3", said);
      if (runs === "2027.2") assert.ok(code !== 0 && !/2027\.3 is running/.test(said), said);
    });
  });

  test("when neither release starts, it says so and what to do", async () => {
    const { calls } = await serverFor("misplaced").deploy("2027.3"), start = calls.findIndex(call => UP_APP.test(call)) + 1;
    const { code, said } = await serverFor("good").deploy("2027.3", { at: start, how: "half", always: true });
    assert.equal(code, 1);
    assert.match(said, /2027\.2 did not start again either, so NO release is running now\. Phones keep everything they hold\.\n/);
    assert.equal(lastLines(said), "When the reason above is gone, start it with: docker compose up --detach app");
  });

  /* ---------- what it refuses ---------- */

  test("it stops with a sentence before anything is changed", async () => {
    const cases: [string, (server: Server) => void, string, RegExp][] = [
      ["a tag nobody made", () => {}, "2027.9", /There is no release 2027\.9 here\. Get the newest ones with: git fetch --tags/],
      ["another compose.yaml", s => writeFileSync(join(s.folder, "compose.yaml"), "name: other"), "2027.3",
        /not the ones of 2027\.3\. Run this first: git checkout 2027\.3/],
      ["no space", s => s.setFree(2), "2027.3", /Only 2 GB are free on this server, and a release needs 3/],
      ["no answer from the database", s => s.set("has-data", ""), "2027.3", /The database does not answer\. Nothing was changed/],
      ["another one at work", s => s.set("locked", ""), "2027.3", /Somebody else is putting a release on this server right now/],
      ["settings are missing", s => s.remove("settings"), "2027.3", /^Set TZ in \.env$/],
    ];
    await forAll(cases, async ([what, change, wish, sentence]) => {
      const server = serverFor("good");
      change(server);
      const { code, said, calls } = await server.deploy(wish);
      assert.equal(code, 1, what);
      assert.match(lastLines(said), sentence);
      assert.deepEqual(callsLike(calls, / up .* (app|next)$/), [], what);
      assert.deepEqual(server.look(), { runs: "2027.2", health: "healthy", current: "2027.2", before: "2027.1", leftovers: [] }, what);
      if (what === "settings are missing") assert.equal(said, "The settings are not complete. Set DB_PASSWORD in .env\nSet TZ in .env\n");
    });
  });

  test("what is not the name of a release shows how to use it, and Docker is not asked at all", async () => {
    await forAll(["--help", "-h", "../2027.3", "2027.3; rm", "--back "], async wish => {
      const { code, said, calls } = await serverFor("good").deploy(wish);
      assert.deepEqual([code, calls], [1, [""]], wish);
      assert.match(said, /^\.\/deploy\.sh 2027\.3 +builds the release[^]*\n\.\/deploy\.sh --back +returns/, wish);
    });
  });

  test("an address that does not answer is a hint and no failure", async () => {
    const server = new Server().history("2027.1").tag("2027.2");
    server.remove("reachable");
    const { code, said } = await server.deploy("2027.2");
    assert.deepEqual([code, lastLines(said)], [0, "But https://scouting.test does not answer from here. README.md says what to check."]);
  });
});

test("git hands out deploy.sh as a program", { skip: IS_WINDOWS && "Windows does not have this mark" }, () => {
  assert.ok(statSync("deploy.sh").mode & 0o100, "Run: git add --chmod=+x deploy.sh");
});
