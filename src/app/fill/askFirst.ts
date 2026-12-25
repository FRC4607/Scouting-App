// What Save asks before it saves. One question at most, and none of them stops a save.
import { kindOf, missing, questionsOf, startAnswers } from "../../shared/form.ts";
import { canonical } from "../../shared/text.ts";
import { NA, type FormDoc, type Item, type Report } from "../../shared/types.ts";
import { freshlyUntapped } from "../phone/states.ts";

/** What the scout can say. "as it is" saves the report without another word. */
export type Reply = "as it is" | "scored nothing" | "did not play";
export interface Ask {
  title: string;
  replies: { reply: Reply; words: string }[];
  empty: string[]; // required questions without an answer, by id
}

export function askFirst(doc: FormDoc, report: Report): Ask | null {
  if (report.outcome === "no_show") return null;
  if (hasCounts(doc) ? saysNothing(doc, report) : isUntouched(doc, report)) return askAboutNothing(doc);
  const empty = missing(doc, report.answers);
  if (!empty.length) return null;
  const names = empty.map(item => item.label).join(", "), one = empty.length === 1;
  return {
    title: one ? names + " has no answer yet." : empty.length + " answers are missing: " + names + ".",
    replies: [{ reply: "as it is", words: one ? "Save without it" : "Save without them" }],
    empty: empty.map(item => item.id),
  };
}

const counters = (doc: FormDoc) => questionsOf(doc).filter(item => item.type === "counter");
const hasCounts = (doc: FormDoc) => doc.about === "robot" && counters(doc).length > 0;

/** A robot that never moved and a scout who forgot to tap give the same zeros. Only the scout knows which one it was. */
function askAboutNothing(doc: FormDoc): Ask {
  const replies: Ask["replies"] = [
    hasCounts(doc) ? { reply: "scored nothing", words: "It scored nothing" } : { reply: "as it is", words: "Save it empty" },
  ];
  if (doc.about === "robot") replies.push({ reply: "did not play", words: "It did not play" });
  return { title: hasCounts(doc) ? "Nothing was counted. What happened?" : "This form is still empty.", replies, empty: [] };
}

/** The questions whose answer is not as it was at the start. A count that went up by mistake and down again is not one of them. */
function changed(doc: FormDoc, { answers }: Report): Item[] {
  const start = startAnswers(doc);
  return questionsOf(doc).filter(item => canonical(answers[item.id] ?? null) !== canonical(start[item.id]));
}
export const isUntouched = (doc: FormDoc, report: Report): boolean => report.outcome === "played" && !changed(doc, report).length;
/** Nothing here says that the robot has played. A comment does not, and neither does an extra button such as Can’t tell. */
const saysNothing = (doc: FormDoc, report: Report): boolean =>
  changed(doc, report).every(item => kindOf(item) === "text" || report.answers[item.id] === NA);

/** The questions to which the scout has written something. */
export const writtenIn = (doc: FormDoc, report: Report): Item[] =>
  questionsOf(doc).filter(item => kindOf(item) === "text" && report.answers[item.id]);

/** The report after the scout has replied. */
export function withReply(doc: FormDoc, report: Report, reply: Reply): Report {
  if (reply === "scored nothing") {
    const ids = counters(doc).map(item => item.id), zeros = Object.fromEntries(ids.map(id => [id, 0]));
    // Somebody has now said that these zeros are real, so they leave the list of what nobody touched.
    return { ...report, answers: { ...report.answers, ...zeros }, untapped: report.untapped.filter(id => !ids.includes(id)) };
  }
  return reply === "did not play" ? { ...report, outcome: "no_show" } : report;
}

/**
 * What goes into the report. Nothing was asked about a robot that was not there, so only what the scout wrote about it stays.
 * And one that was taken back counts again when it is saved.
 */
export function asSaved(doc: FormDoc, { takenBack: _, ...report }: Report): Report {
  if (report.outcome === "played") return report;
  const answers = Object.fromEntries(writtenIn(doc, report).map(({ id }) => [id, report.answers[id]!]));
  return { ...report, answers, untapped: [] };
}

/** The robot did play after all. What was counted before is still there until the report is saved. After that its form starts anew. */
export function playedAfterAll(doc: FormDoc, report: Report): Report {
  const fresh = freshlyUntapped(doc).filter(id => !(id in report.answers));
  return { ...report, outcome: "played", answers: { ...startAnswers(doc), ...report.answers }, untapped: [...report.untapped, ...fresh] };
}
