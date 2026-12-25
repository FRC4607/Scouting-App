// Ports for tests: 5311 to 5319 for those of the server, and a row of its own for each other folder.
// Test files run at the same time, so whoever starts a server tries one port after the other.
import { createServer, type RequestListener } from "node:http";

const PORTS = [5311, 5312, 5313, 5314, 5315, 5316, 5317];
/** The development server listens on 127.0.0.1 only. Windows gives it a port that another server has on all addresses, so it gets its own. */
export const DEV_PORTS = [5318, 5319];

/** Fails at once when somebody has the port. Starting a whole server only to find that out keeps a processor busy. */
async function probe(port: number): Promise<void> {
  for (const host of ["127.0.0.1", undefined]) await new Promise<void>((free, taken) => {
    const server = createServer().once("error", taken).listen(port, host, () => server.close(() => free()));
  });
}

const PATIENCE = 20 * 60_000; // ms; when there are more test files than ports, some wait until others are done

/** start must fail with the code EADDRINUSE when somebody else has the port. */
export async function withPort<T>(start: (port: number) => Promise<T>, ports = PORTS): Promise<T> {
  for (let n = process.pid, until = Date.now() + PATIENCE; ; n++) {
    const port = ports[n % ports.length]!;
    try {
      await probe(port);
      return await start(port);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE" || Date.now() > until) throw e;
      await new Promise(done => setTimeout(done, 50));
    }
  }
}

export interface SmallServer {
  base: string; // its address
  close(): Promise<void>;
}
/** For a few files, or in the place of a server in the outside world. */
export async function listen(answer: RequestListener, ports = PORTS): Promise<SmallServer> {
  return withPort(async port => {
    const server = createServer(answer);
    await new Promise<void>((done, fail) => server.once("error", fail).listen(port, done));
    return {
      base: "http://localhost:" + port,
      close: () => new Promise(done => { server.close(() => done()); server.closeAllConnections(); }),
    };
  }, ports);
}

/**
 * For the option --import of a server that a test starts as a process of its own.
 * Windows cannot send it a signal, so a line on its input, such as SIGTERM, stands in for one.
 */
export const STOPPER = "data:text/javascript," + encodeURIComponent(
  'process.stdin.on("data", line => process.emit(String(line).trim())); process.stdin.unref();',
);
