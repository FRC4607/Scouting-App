// What the canvas needs to draw a result screen: the reports of the event, or made-up ones as long as there are none, and a team.
import { computed, ref } from "vue";
import { nameOf } from "../../shared/form.ts";
import { madeUpRows } from "../../shared/madeup.ts";
import { resultsFrom, tilesWithout, type Question } from "../../shared/results.ts";
import type { Item, PageDoc } from "../../shared/types.ts";
import { bundle } from "../phone/bundle.ts";
import { results } from "../results/data.ts";

/** doc: null while something else than a result screen is open. questions: those of all forms, also what they no longer ask. */
export function useScreen(doc: () => PageDoc | null, questions: () => Question[]) {
  const isMadeUp = computed(() => !results.value.rows.length);
  const shown = computed(() => {
    const { designs = [], event = null } = bundle.value ?? {};
    return isMadeUp.value ? resultsFrom(madeUpRows(designs, event), questions(), event) : results.value;
  });

  /** A tile about something that no phone asks has nothing to show, now or at the next event. It says what to do instead. */
  const screen = computed((): PageDoc | null => {
    const now = doc(), away = new Set((bundle.value?.away ?? []).map(({ id }) => id)), all = questions();
    if (!now) return null;
    const empty = tilesWithout(now, new Set(all.filter(({ form, until }) => until === null && !away.has(form)).flatMap(({ ids }) => ids)));
    const told = (item: Item): Item => {
      const old = all.find(({ ids }) => ids.some(id => Object.values(item.set).flat().includes(id)));
      const why = old && away.has(old.form) ? old.title + " is off the phones" : "No longer asked";
      return { ...item, type: "heading", label: nameOf(item, all), help: why + ". Pick another question.", set: {} };
    };
    return { ...now, items: now.items.map(item => (empty.includes(item) ? told(item) : item)) };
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
