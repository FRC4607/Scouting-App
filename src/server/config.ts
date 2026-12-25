// Reads the environment, once, at the start. Secrets live only there: never in a file of the project and never in the app.
import { list } from "../shared/text.ts";

export interface Config {
  dev: boolean;
  database: string | null; // address of the PostgreSQL server; null is the embedded one, which only development uses
  publicUrl: string; // "https://scouting.example.org", without a slash at the end
  data: string; // folder for photos and backups
  port: number;
  tbaKey: string | null; // for The Blue Alliance
  toolsPassword: string | null; // for the role "tools", with which other programs read the tables
  backup: { url: string; user: string; password: string } | null; // the second machine
}

type Env = Record<string, string | undefined>;

export function readEnvironment(): Env {
  try {
    process.loadEnvFile(); // .env in the working folder; what is set outside wins
  } catch {
    // There is none. That is fine when the variables come from somewhere else.
  }
  return process.env;
}

/** Throws an Error with one sentence when something is missing or wrong. */
export function readConfig(env: Env, dev: boolean): Config {
  const port = Number(env.PORT || (dev ? 5173 : 8080));
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("PORT must be a number, for example 8080.");
  return dev ? development(env, port) : production(env, port);
}

/** Ignores every address and password of the real server, so nothing done in development can reach it. */
function development(env: Env, port: number): Config {
  return {
    dev: true,
    database: env.DEV_DATABASE_URL || null,
    publicUrl: "http://localhost:" + port,
    data: "data/dev",
    port,
    tbaKey: env.TBA_KEY || null,
    toolsPassword: null,
    backup: null,
  };
}

function production(env: Env, port: number): Config {
  const missing = ["DATABASE_URL", "PUBLIC_URL"].filter(name => !env[name]);
  if (missing.length) throw new Error("Set " + list(missing) + " before starting the server. The README says what belongs there.");
  const { BACKUP_URL, BACKUP_USER = "", BACKUP_PASSWORD = "" } = env;
  return {
    dev: false,
    database: databaseAddress(env.DATABASE_URL!),
    publicUrl: publicAddress(env.PUBLIC_URL!),
    data: env.DATA_DIR || "data",
    port,
    tbaKey: env.TBA_KEY || null,
    toolsPassword: env.TOOLS_PASSWORD || null,
    backup: BACKUP_URL ? { url: backupAddress(BACKUP_URL), user: BACKUP_USER, password: BACKUP_PASSWORD } : null,
  };
}

/* The sentences below never repeat the value, because it may hold a password. */

function databaseAddress(value: string): string {
  if (/^postgres(ql)?:$/.test(URL.parse(value)?.protocol ?? "")) return value;
  throw new Error("DATABASE_URL must look like postgres://user:password@host:5432/name, "
    + "with characters such as # or @ in the password written as %23 or %40.");
}

function publicAddress(value: string): string {
  const url = URL.parse(value);
  if (url && (url.protocol === "https:" || isLocal(url.hostname)) && url.pathname === "/") return url.origin;
  throw new Error("PUBLIC_URL must be the address people open, for example https://scouting.example.org, without a folder behind it. "
    + "It needs https, because phones work without signal only there.");
}

function backupAddress(value: string): string {
  const url = URL.parse(value);
  if (url && /^https?:$/.test(url.protocol) && !url.username && !url.password) return url.href.replace(/\/+$/, "");
  throw new Error("BACKUP_URL must be the address of a folder, and the user and the password belong in BACKUP_USER and BACKUP_PASSWORD.");
}

export const isLocal = (host: string) => ["localhost", "127.0.0.1", "[::1]"].includes(host) || host.endsWith(".localhost");
