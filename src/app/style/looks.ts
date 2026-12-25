// The three looks an admin can begin with. The name of the app and its logo are not in here, because they belong to the team.
import type { LookDoc } from "../../shared/types.ts";

export type LookName = "dunes" | "hex" | "sunlight";

interface Ready {
  name: string; // the one people see
  look: Omit<LookDoc, "kind" | "app" | "logo">; // laid over the look of a team, it changes all of it but the name and the logo
}
export const LOOKS: Record<LookName, Ready> = {
  // What a new server and a phone that has not joined yet wear. A test keeps it equal to start/look.json and base.css.
  dunes: {
    name: "Dunes",
    look: {
      preset: "dunes", ground: "#efe2cd", panel: "#ffffff", ink: "#1b1814",
      soft: "#665b4c", line: "#d8c6a8", accent: "#f2b45f", radius: 12, size: "normal", edge: 1,
    },
  },
  hex: {
    name: "Hex",
    look: {
      preset: "hex", ground: "#171717", panel: "#262626", ink: "#ffffff",
      soft: "#bdbdbd", line: "#444444", accent: "#ffffff", radius: 2, size: "normal", edge: 1,
    },
  },
  sunlight: {
    name: "Sunlight",
    look: {
      preset: "sunlight", ground: "#ffffff", panel: "#ffffff", ink: "#000000",
      soft: "#2e2e2e", line: "#000000", accent: "#ffd60a", radius: 6, size: "large", edge: 2,
    },
  },
};
