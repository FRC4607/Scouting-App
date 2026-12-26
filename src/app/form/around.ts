// What a widget may need to know about the report it stands in. The form screen provides it, see src/app/fill/Fill.vue.
import type { InjectionKey } from "vue";

export interface Around {
  red: string[]; // teams of the match, empty in the pits
  blue: string[];
  teamName(team: string): string;
  /**
   * Stores a picture and puts it into the answer to this question, one after the other in the order they were taken. Rejects with a sentence
   * for the scout. In the app this is addPhoto() in src/app/fill/openReport.ts.
   */
  keep(file: Blob, question: string): Promise<unknown>;
  /** An address for an <img>, or null when the picture is neither on this phone nor on the server. */
  picture(id: string): Promise<string | null>;
  typesCounts?: true; // the number of every counter is a box: an admin puts a count right and does not count again
}
export const AROUND: InjectionKey<Around> = Symbol("around");
