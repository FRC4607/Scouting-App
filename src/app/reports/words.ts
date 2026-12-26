// One report in words: what the scout has said, what was corrected, and everything that ever happened to it. Nobody ever reads an id.
import { cell, isEmpty } from "../../shared/answers.ts";
import type { ReportFile, Status } from "../../shared/api.ts";
import { valueOf } from "../../shared/fixes.ts";
import { askedIn, checkAnswer, questionsOf } from "../../shared/form.ts";
import { matchName, seatName } from "../../shared/schedule.ts";
import { canonical, count } from "../../shared/text.ts";
import { PLACES } from "../../shared/types.ts";
import type { Answer, FixField, Report, Seat } from "../../shared/types.ts";

const NAMES: Partial<Record<FixField, string>> = { event: "the event", match: "the match", seat: "the robot", team: "the team" };

/** The first letters of a long text. An emoji is never cut in half. */
function cut(text: string, most: number): string {
  const letters = [...text];
  return letters.length > most ? letters.slice(0, most).join("").trimEnd() + "…" : text;
}

export type Words = ReturnType<typeof wordsFor>;
interface Past {
  who: string;
  did: string;
  at: string;
  isUndone?: boolean;
}

export function wordsFor({ version, sent, savedAt, earlier, fixes }: ReportFile, events: Status["events"]) {
  const asked = new Map(version && askedIn([version]).map(q => [q.id, q]));
  const items = new Map(version && questionsOf(version.doc).map(item => [item.id, item]));
  const places: Partial<Record<FixField, (value: string) => string>> = {
    event: key => events.find(event => event.key === key)?.name ?? key,
    match: key => matchName(key, true),
    seat: seat => seatName(seat as Seat),
    team: team => team,
    outcome: outcome => (outcome === "played" ? "played" : "did not play"),
  };
  const nameOf = (field: FixField): string => NAMES[field] ?? asked.get(field.slice(8))?.label ?? "a question that this form does not have";

  /** most: so many letters of a text at most. */
  function show(field: FixField, value: Answer, most = 120): string {
    const id = field.slice(8), q = asked.get(id), place = places[field];
    if (isEmpty(value)) return "nothing";
    if (place) return place(value as string);
    // What does not fit is shown as it came, because somebody has to find out what the scout meant.
    const isOdd = !q || (q.kind !== "choice" && checkAnswer(items.get(id)!, value) !== null);
    if (typeof value === "string" && (isOdd || q.kind === "text")) return "“" + cut(value, most) + "”";
    if (isOdd) return cut(canonical(value), most);
    return q.kind === "photos" ? count((value as string[]).length, "photo") : [cell(value, q), q.words.unit].filter(Boolean).join(" ");
  }
  /** "changed Teleop cycles from 7 to 8", to follow the name of a person. */
  function did(field: FixField, from: Answer, to: Answer): string {
    if (field === "counted") return to ? "counted this report again" : "left this report out";
    if (field === "outcome") return "said that it " + show(field, to);
    return "changed " + nameOf(field) + " from " + show(field, from) + " to " + show(field, to);
  }

  /** What is new in a save of the scout. */
  function news(report: Report, before: Report | undefined): string[] {
    if (!before) return ["saved this report"];
    const questions = new Set([...Object.keys(before.answers), ...Object.keys(report.answers)].map(id => `answers.${id}` as const));
    const changed = [...PLACES, ...questions].filter(field => canonical(valueOf(before, field)) !== canonical(valueOf(report, field)));
    return [
      ...(before.scout === report.scout ? [] : ["is the scout now, before it was " + before.scout]),
      ...(before.takenBack === report.takenBack ? [] : [report.takenBack ? "took this report back" : "saved it again, so that it counts"]),
      ...changed.map(field => did(field, valueOf(before, field), valueOf(report, field))),
    ];
  }

  /** By the clock of the server, as corrections have it. That of the phone was off by as much as when it saved this last. */
  function timeOf(report: Report): string {
    const at = Date.parse(report.savedAt) + Date.parse(savedAt) - Date.parse(sent.savedAt);
    return Number.isNaN(at) ? savedAt : new Date(at).toISOString();
  }

  return {
    nameOf, show, news,
    isAsked: (field: FixField): boolean => asked.has(field.slice(8)),

    /** "Avery said 7" */
    said(field: FixField): string {
      const value = valueOf(sent, field), words = show(field, value, Infinity), who = sent.scout;
      if (field === "event") return who + " saved it in " + words;
      if (field === "outcome") return who + " said that it " + words;
      return who + (isEmpty(value) ? " left it empty" : asked.get(field.slice(8))?.kind === "photos" ? " took " + words : " said " + words);
    },

    /** What the scout has saved and what admins have corrected, the latest first. */
    history(): Past[] {
      const all: Past[] = fixes.map(({ by, at, undone, field, was, value }) => ({ who: by, at, isUndone: undone, did: did(field, was, value) }));
      for (const [n, report] of [...earlier, sent].entries())
        for (const did of news(report, earlier[n - 1])) all.push({ who: report.scout, did, at: timeOf(report) });
      return all.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    },
  };
}
