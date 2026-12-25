// The second machine: a folder on a file server that speaks WebDAV, such as Nextcloud or a network drive.

export interface SecondMachine {
  url: string;
  user: string;
  password: string;
}
type Bytes = Uint8Array<ArrayBuffer>;

/** size is how much will travel, in bytes. */
async function ask(place: SecondMachine, method: string, path: string, size: number, stop?: AbortSignal, body?: Bytes): Promise<Response> {
  const enough = AbortSignal.timeout(30_000 + Math.round(size / 20)); // half a minute, and longer for large files on a slow line
  return fetch(place.url + "/" + path, {
    method,
    body,
    headers: {
      "authorization": "Basic " + Buffer.from(place.user + ":" + place.password).toString("base64"),
      "accept-encoding": "identity", // or the size of a packed answer would be compared with the size of the file
    },
    redirect: "manual", // a page to sign in is no file server, and the password must not travel on
    signal: stop ? AbortSignal.any([enough, stop]) : enough,
  });
}

/** Fine when the folder is there already. When it cannot be made, the first file will say so. */
export async function makeFolder(place: SecondMachine, path: string): Promise<void> {
  const answer = await ask(place, "MKCOL", path, 0);
  await answer.body?.cancel();
}

/**
 * Sends a file and then asks for its size, because an answer alone proves nothing: anything between here and there can say "fine".
 * Gives null when the copy is there, else what the other machine answered. Throws when it cannot be reached.
 */
export async function putFile(place: SecondMachine, path: string, bytes: Bytes, stop?: AbortSignal): Promise<string | null> {
  const put = await ask(place, "PUT", path, bytes.length, stop, bytes);
  await put.body?.cancel();
  if (![200, 201, 204].includes(put.status)) return String(put.status);
  const head = await ask(place, "HEAD", path, 0, stop);
  const isThere = head.status === 200 && head.headers.get("content-length") === String(bytes.length);
  return isThere ? null : "something else than the file";
}

export async function getFile(place: SecondMachine, path: string, size: number): Promise<Bytes | null> {
  const answer = await ask(place, "GET", path, size);
  if (answer.status === 200) return new Uint8Array(await answer.arrayBuffer());
  await answer.body?.cancel();
  return null;
}
