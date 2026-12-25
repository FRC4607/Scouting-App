// Ports for tests. Many test files run at the same time, and so may those of another copy of this project.
// So no file has a port of its own: whoever starts a server takes a free one by chance.
import { createServer, type RequestListener } from "node:http";

const FIRST = 20_000, MANY = 12_000; // below the ports a system gives to programs that only call others. Chrome refuses none of them

/**
 * Fails at once when somebody has the port. Starting a whole server only to find that out keeps a processor busy.
 * It tries both addresses, because Windows gives a port on all of them although the development server has it on 127.0.0.1.
 */
async function probe(port: number): Promise<void> {
  for (const host of ["127.0.0.1", undefined]) await new Promise<void>((free, taken) => {
    const server = createServer().once("error", taken).listen(port, host, () => server.close(() => free()));
  });
}

const PATIENCE = 60_000; // ms, for a server that comes back to the port it had
const isTaken = (e: unknown) => ["EADDRINUSE", "EACCES"].includes((e as NodeJS.ErrnoException).code ?? ""); // Windows keeps some for itself

/** start must fail with the code EADDRINUSE when somebody else has the port. With own it is that one and no other. */
export async function withPort<T>(start: (port: number) => Promise<T>, own?: number): Promise<T> {
  for (const until = Date.now() + PATIENCE; ;) {
    const port = own ?? FIRST + Math.floor(Math.random() * MANY);
    try {
      await probe(port);
      return await start(port);
    } catch (e) {
      if (!isTaken(e) || Date.now() > until) throw e;
      await new Promise(done => setTimeout(done, 50));
    }
  }
}
/** For a program that starts its server later. */
export const freePort = (): Promise<number> => withPort(async port => port);

export interface SmallServer {
  base: string; // its address
  close(): Promise<void>;
}
/** For a few files, or in the place of a server in the outside world. */
export async function listen(answer: RequestListener): Promise<SmallServer> {
  return withPort(async port => {
    const server = createServer(answer);
    await new Promise<void>((done, fail) => server.once("error", fail).listen(port, done));
    return {
      base: "http://localhost:" + port,
      close: () => new Promise(done => { server.close(() => done()); server.closeAllConnections(); }),
    };
  });
}

/**
 * For the option --import of a server that a test starts as a process of its own.
 * Windows cannot send it a signal, so a line on its input, such as SIGTERM, stands in for one.
 */
export const STOPPER = "data:text/javascript," + encodeURIComponent(
  'process.stdin.on("data", line => process.emit(String(line).trim())); process.stdin.unref();',
);
