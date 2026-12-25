// What the canvas needs to draw a result screen: the reports of the event, or made-up ones as long as there are none, and a team.
import { computed, ref } from "vue";
import { nameOf } from "../../shared/form.ts";
import { madeUpRows } from "../../shared/madeup.ts";
import { resultsFrom, type Question } from "../../shared/results.ts";
import type { Item, PageDoc } from "../../shared/types.ts";
import { widgets } from "../../widgets/index.ts";
import { bundle } from "../phone/bundle.ts";
import { results } from "../results/data.ts";

/** doc: null while something else than a result screen is open. questions: those of all forms, also what they no longer ask. */
export function useScreen(doc: () => PageDoc | null, questions: () => Question[]) {
  const isMadeUp = computed(() => !results.value.rows.length);
  const shown = computed(() => {
    const { designs = [], event = null } = bundle.value ?? {};
    return isMadeUp.value ? resultsFrom(madeUpRows(designs, event), questions(), event) : results.value;
  });

  /** A tile whose question no form asks any more has nothing to show. It says what to do instead. */
  function told(item: Item): Item {
    const setting = widgets.get(item.type)?.settings.find(({ is }) => is === "question"), id = setting && item.set[setting.id];
    if (!id || questions().some(({ ids, until }) => ids.includes(id) && until === null)) return item;
    return { ...item, type: "heading", label: nameOf(item, questions()), help: "No longer asked. Pick another question.", set: {} };
  }
  const screen = computed((): PageDoc | null => {
    const now = doc();
    return now && { ...now, items: now.items.map(told) };
  });

  const chosen = ref<string | null>(null);
  /** For a screen about one team: the one with the most reports, until somebody chooses another one. */
  const team = computed(() => {
    if (screen.value?.about !== "team") return null;
    const { teams, watched } = shown.value, reports = (number: string) => watched(number).played.length;
    return chosen.value ?? teams.reduce((best, { number }) => (reports(number) > reports(best) ? number : best), teams[0]?.number ?? "");
  });

  return { screen, shown, isMadeUp, team, chosen };
}
