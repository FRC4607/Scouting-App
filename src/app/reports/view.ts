// What the list of reports shows: what was picked and typed above it, and how far it was scrolled. It stays while one of them is open.
import { shallowReactive, watch } from "vue";
import type { ReportLine } from "../../shared/api.ts";
import { path } from "../route.ts";

const START = {
  event: "", // key; empty for the active one
  typed: "",
  only: "" as "" | "look" | "out", // those that need a look, or those that do not count
  isWhole: false, // also what comes after the first ones
  top: 0, // px
  opened: "", // address of the report that was opened last
  lines: [] as ReportLine[], // as the server has given them last
  from: "", // the event of these lines
  asked: 0, // when they were asked for, in ms since the app was opened
};
export const view = shallowReactive({ ...START });
watch(path, now => { if (!now.startsWith("/reports")) Object.assign(view, START); });
