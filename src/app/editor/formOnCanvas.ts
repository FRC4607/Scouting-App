// What the canvas needs to draw a form: its pages, a robot of the event, and the answers of somebody who tries it.
// That goes by the rules of the form screen, only that nothing is stored.
import { computed, provide, ref, type Ref } from "vue";
import { pagesToFill, startAnswers } from "../../shared/form.ts";
import { PLAN } from "../../shared/madeup.ts";
import { uuid } from "../../shared/text.ts";
import type { Answer, Answers, FormDoc, Item } from "../../shared/types.ts";
import { teamName } from "../common/lookup.ts";
import { AROUND } from "../form/around.ts";
import { bundle } from "../phone/bundle.ts";
import { freshlyUntapped } from "../phone/states.ts";
import { placeholderOf } from "./parts.ts";

/** doc: null while something else than a form is open. */
export function useForm(doc: () => FormDoc | null, openPage: Ref<string | null>, isTrying: boolean) {
  /** With words for everything that has none yet. */
  const form = computed((): FormDoc | null => {
    const now = doc(), named = (item: Item) => (item.label ? item : { ...item, label: placeholderOf(item) });
    return now && { ...now, pages: now.pages.map(page => ({ ...page, title: page.title || "New page", items: page.items.map(named) })) };
  });
  const pages = computed(() => (!form.value ? [] : isTrying ? pagesToFill(form.value) : form.value.pages));
  const page = computed(() => pages.value.find(({ id }) => id === openPage.value) ?? pages.value[0]);
  const next = computed(() => pages.value[pages.value.indexOf(page.value!) + 1]);

  /** For the bumper, and for questions about the teams of a match. */
  const match = computed(() => bundle.value?.event?.matches.find(({ red }) => red[1]) ?? PLAN);
  const robot = computed(() => {
    const { about, title } = form.value!, team = about === "match" ? null : match.value.red[1]!;
    const seat = about === "robot" ? "red2" as const : null;
    return { team, name: teamName(team), match: about === "team" ? null : match.value.key, seat, title };
  });

  /* ---------- answers ---------- */

  const given = ref<Answers>({}), taps = ref<[question: string, before: Answer][]>([]);
  const answers = computed((): Answers => (form.value ? { ...startAnswers(form.value), ...given.value } : {}));
  const bigOnes = computed(() => (form.value?.pages ?? []).flatMap(({ big, items }) => (big ? items.map(({ id }) => id) : [])));
  const untapped = computed(() => (form.value ? freshlyUntapped(form.value) : [])
    .filter(id => bigOnes.value.includes(id) && !taps.value.some(([tapped]) => tapped === id)));

  function answer(question: string, value: Answer): void {
    if (bigOnes.value.includes(question)) taps.value.push([question, answers.value[question] ?? null]); // for Undo, below the big buttons
    given.value[question] = value;
  }
  function undo(): void {
    const last = taps.value.pop();
    if (last) given.value[last[0]] = last[1];
  }

  const pictures = new Map<string, string>();
  provide(AROUND, {
    get red() { return match.value.red; },
    get blue() { return match.value.blue; },
    teamName,
    async keep(file, question) {
      const id = uuid(), before = answers.value[question];
      pictures.set(id, URL.createObjectURL(file));
      answer(question, [...(Array.isArray(before) ? before : []), id]);
    },
    picture: async id => pictures.get(id) ?? null,
  });

  return { form, pages, page, next, robot, answers, taps, untapped, answer, undo };
}
