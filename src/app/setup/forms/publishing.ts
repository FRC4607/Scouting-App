// Publishing a form from a file, step by step: read the file, ask the server what would happen, collect what only a person knows, publish.
import { computed, reactive, ref, shallowRef } from "vue";
import type { DesignFile, Publish, PublishPreview } from "../../../shared/api.ts";
import { readFormFile, withNewIds, type FormFile } from "../../../shared/formfile.ts";
import { newId } from "../../../shared/text.ts";
import type { Version } from "../../../shared/types.ts";
import { sentenceOf } from "../../common/said.ts";
import { call, Failed } from "../../phone/api.ts";
import { refresh } from "../../phone/bundle.ts";
import { load } from "../status.ts";
import { useWork } from "../work.ts";

export type Reworded = PublishPreview["asks"][number];

export function usePublishing(slug: () => string) {
  const { busy, outcome, run } = useWork();
  const file = shallowRef<FormFile | null>(null);
  const live = shallowRef<{ id: string; number: number } | null>(); // null: nothing is live yet; undefined: not asked yet
  const preview = shallowRef<PublishPreview | null>(null);
  const looking = ref(false); // the preview is being worked out, so the one on the screen may be older than the last answer
  const trouble = ref(""); // why there is no newer preview
  const note = ref("");
  const address = () => "/api/admin/designs/" + slug();

  /* ---------- new words ---------- */

  const asks = shallowRef<Reworded[]>([]); // everything that has new words, answered or not
  /** By key of the question or option: null when it still means the same, else the id it gets because it means something else. */
  const answers = reactive(new Map<string, string | null>());
  const isNew = (key: string) => typeof answers.get(key) === "string";
  /** The options of a question that starts anew need no answer. */
  const questions = computed(() => asks.value.filter(({ key, option }) => !option || !isNew(key.split("/")[0]!)));
  const open = computed(() => questions.value.filter(({ key }) => !answers.has(key)).length);

  function answer({ key, option }: Reworded, isSame: boolean): void {
    const was = isNew(key);
    if (!isSame && was) return;
    answers.set(key, isSame ? null : newId(option ? "o" : "q"));
    if (was === isSame) void look(); // the form has changed, and so does what would happen
  }

  /* ---------- what would happen ---------- */

  function wish(): Publish {
    const ids = new Map([...answers].filter((one): one is [string, string] => one[1] !== null));
    const same = questions.value.filter(({ key }) => answers.get(key) === null).map(({ key, now }) => ({ key, now }));
    return { doc: withNewIds(file.value!.doc, ids), base: file.value!.base ?? live.value?.id ?? null, same, note: note.value.trim() };
  }

  async function findLive(): Promise<void> {
    try {
      const { base, versions } = (await call<DesignFile>("GET", address())).reply;
      live.value = versions.find(version => version.id === base) ?? null;
    } catch (e) {
      if (!(e instanceof Failed) || e.status !== 404) throw e;
      live.value = null; // a new form
    }
  }

  let turn = 0; // when somebody answers quickly, only the last look counts
  async function look(): Promise<void> {
    const mine = ++turn;
    looking.value = true;
    trouble.value = "";
    try {
      if (live.value === undefined) await findLive();
      const { reply } = await call<PublishPreview>("POST", address() + "/try", { ...wish(), same: [] });
      if (reply.stops.length) await Promise.all([findLive(), refresh()]); // perhaps because somebody has published meanwhile
      if (mine !== turn) return;
      preview.value = reply;
      // The server does not ask again about what got a new id. It stays in the list here, because somebody may think again.
      asks.value = [...asks.value, ...reply.asks.filter(ask => !asks.value.some(old => old.key === ask.key))];
    } catch (e) {
      if (mine === turn) trouble.value = sentenceOf(e);
    } finally {
      if (mine === turn) looking.value = false;
    }
  }
  /** The file was made from an older version than the one that is live. */
  const isOld = computed(() => !!live.value && !!file.value?.base && file.value.base !== live.value.id);

  /* ---------- the steps ---------- */

  function forgetAnswers(): void {
    asks.value = [];
    answers.clear();
  }
  function forget(): void {
    turn++; // a look that is still going on counts no more
    [file.value, live.value, preview.value, looking.value, trouble.value] = [null, undefined, null, false, ""];
    forgetAnswers();
  }

  function take(read: FormFile): void {
    forget();
    file.value = read;
    void look();
  }
  /** check throws an Error with a sentence when it is the wrong file. */
  const pick = (picked: Blob, check: (read: FormFile) => FormFile) => run(async () => {
    take(check(readFormFile(new Uint8Array(await picked.arrayBuffer()))));
  });

  /** Takes the live version as the one this file was made from. The list of changes then shows what gets lost. */
  function goOn(): void {
    file.value = { ...file.value!, base: live.value!.id };
    forgetAnswers(); // the words may be new in another way now
    void look();
  }

  const publish = () => run(async () => {
    try {
      const { number } = (await call<Version>("POST", address() + "/publish", wish())).reply;
      forget();
      note.value = "";
      void Promise.all([refresh(), load()]);
      return "Version " + number + " is live.";
    } catch (e) {
      if (e instanceof Failed && e.ours) void look(); // the server sees something that this page does not know yet
      throw e;
    }
  });

  return {
    busy, outcome, file, live, preview, looking, trouble, note, questions, answers, open, answer, look, isOld, take, pick, goOn, publish, forget,
  };
}
