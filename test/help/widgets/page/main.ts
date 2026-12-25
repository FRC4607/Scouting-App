// Shows every widget in every state. Run "npx vite" and open /test/help/widgets/page/index.html
// Add ?look=hex or ?look=sunlight for another look, and ?form=match for one form that fills the screen.
// With &answers={"q_7b5aaf2d2d76":3} that form starts with these answers, as a draft or a saved report would.
import { createApp, h } from "vue";
import "../../../../src/app/style/base.css";
import { wear } from "../../../../src/app/style/look.ts";
import type { LookName } from "../../../../src/app/style/looks.ts";
import FormFrame from "./FormFrame.vue";
import Gallery from "./Gallery.vue";
import { forms, looks, type FormName } from "../../samples.ts";

const wish = new URLSearchParams(location.search);
const form = forms[wish.get("form") as FormName];
const filled = JSON.parse(wish.get("answers") ?? "{}");

wear(looks[(wish.get("look") ?? "dunes") as LookName]);
createApp({ render: () => (form ? h(FormFrame, { ...form, filled }) : h(Gallery)) }).mount("#app");
