// Runs all tests, for "npm test". Many files start a browser, a server and a database of their own. More than eight at once
// are not faster, and on a computer with many processors they only take each other's breath away.
import { availableParallelism } from "node:os";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { tellGitHub } from "./help/github.ts";

const results = run({ globPatterns: ["test/**/*.test.ts"], concurrency: Math.max(1, Math.min(8, availableParallelism() - 1)) })
  .on("test:fail", () => { process.exitCode = 1; });
if (process.env.GITHUB_ACTIONS) tellGitHub(results);
results.compose(spec).pipe(process.stdout);
