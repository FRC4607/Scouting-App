// Two kinds of trouble: a request that ends with a sentence for a person, and a problem that belongs in the server's log.

interface Refusal extends Error {
  status: number;
}

/** Ends what is going on. The sentence reaches the person, so it says what happened and what to do next. */
export function refuse(status: number, sentence: string): never {
  throw Object.assign(new Error(sentence), { status });
}
/** For what none of our own screens would send. */
export function refuseUnreadable(): never {
  refuse(400, "The server could not read this. Reload the page and try again.");
}

/** One of our own errors, whose message is a sentence for a person. All others belong in the log. */
export const isSentence = (e: unknown): e is Error => e instanceof Error && e.constructor === Error && !("code" in e);

/** Asks for the status and not for a class: in development the same file can be loaded twice, and then classes differ. */
export const isRefusal = (e: unknown): e is Refusal => e instanceof Error && typeof (e as Refusal).status === "number";

/** For the people who run the server. Never prints the error object itself, because some carry an address with a password in it. */
export function logProblem(what: string, e: unknown): void {
  console.error(new Date().toISOString(), what + ":", tell(e));
}
function tell(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  return (e.stack ?? e.message) + (e.cause ? "\n  because of " + tell(e.cause) : "");
}
