<script setup lang="ts">
// My reports: everything this phone holds, with what still has to happen to it. Beside it stands who scouts with this phone and what it runs.
import { computed, ref, useTemplateRef } from "vue";
import JoinForm from "../common/JoinForm.vue";
import { titleOf } from "../common/lookup.ts";
import { points } from "../common/readiness.ts";
import ReadyList from "../common/ReadyList.vue";
import ReportRow from "../common/ReportRow.vue";
import { hasLost, takeAgain } from "../common/reports.ts";
import { rest } from "../common/rest.ts";
import { attempt, say } from "../common/said.ts";
import ScreenHead from "../common/ScreenHead.vue";
import Sheet from "../common/Sheet.vue";
import { focusOn } from "../common/work.ts";
import { bundle, rename } from "../phone/bundle.ts";
import { allSent, drop, joinAgain, kept, send, type Kept } from "../phone/queue.ts";
import { build } from "../phone/update.ts";
import { path } from "../route.ts";
import { Icon } from "../style/icons.ts";

/** In the evening of an event there can be 150 reports, and a weak phone needs seconds to draw them all. */
const MOST = 12;
const isWhole = ref<Record<string, boolean>>({}); // by title: groups the scout wants to see to the end

const groups = computed(() => {
  const unfinished = kept.value.filter(k => k.draft), saved = kept.value.filter(k => !k.draft);
  return [
    { title: "Not finished", reports: unfinished },
    { title: "Needs attention", reports: saved.filter(k => k.state === "trouble") },
    { title: "Waiting", reports: saved.filter(k => k.state === "waiting" || k.state === "sending") },
    { title: "Sent", reports: saved.filter(k => k.state === "sent") },
  ].filter(group => group.reports.length);
});
/** The newest ones. */
const shown = (title: string, reports: Kept[]) => (isWhole.value[title] ? reports : reports.slice(0, MOST));

/** The button goes away with the tap, so the keyboard goes on at the first report that was not there before. */
function showAll(title: string, { currentTarget }: MouseEvent) {
  const group = (currentTarget as HTMLElement).closest("section")!;
  isWhole.value[title] = true;
  void focusOn(() => group.querySelectorAll<HTMLElement>(".card > a")[MOST]);
}

function joined() {
  if (path.value !== "/mine") return; // with a weak signal somebody can be filling in a form by then
  say("This phone has joined again.");
  if (!phone.value?.contains(document.activeElement)) void rest(); // somebody can be typing another name below by then
}

/* ---------- throwing away ---------- */

const leaving = ref<Kept | null>(null);

function throwAway() {
  const { id, report } = leaving.value!;
  leaving.value = null;
  void attempt(async () => {
    await drop(id);
    say(report ? "The change is gone. The report is as you saved it." : "The report is gone.");
  });
}

/* ---------- this phone ---------- */

const name = computed(() => bundle.value!.me.name);
/** Whoever helps with a phone asks for these. */
const forms = computed(() => bundle.value!.designs.filter(d => d.kind === "form").map(d => titleOf(d) + " version " + d.live.number).join(", "));

const isRenaming = ref(false), phone = useTemplateRef<HTMLElement>("phone");
/** What was pressed is gone after it. The keyboard goes on in the box for the name, and from there back to the button. */
function askName(isAsking: boolean) {
  isRenaming.value = isAsking;
  void focusOn(() => phone.value?.querySelector<HTMLElement>(isAsking ? "input" : "button"));
}
function renamed() {
  send(); // so that the server hears of it soon
  isRenaming.value = false;
  say("This phone scouts for " + name.value + " now.");
  void rest();
}
</script>

<template>
  <ScreenHead title="My reports" />
  <main class="screen-body">
    <div class="page">
      <div class="list">
        <section v-if="joinAgain" class="card join" aria-label="Join again">
          <h2>Join again to send</h2>
          <p>
            The server does not know this phone any more. Type the team code, and your reports go out.
            Nothing is lost, and you can go on scouting.
          </p>
          <JoinForm :name="name" action="Join again" @joined="joined" />
        </section>

        <p v-if="!kept.length" class="words">Nothing here yet. Reports you save show up here, with how far they are.</p>
        <section v-for="{ title, reports } in groups" :key="title" class="group" :aria-label="title">
          <h2>{{ title }} <small>{{ reports.length }}</small></h2>
          <div class="reports">
            <div v-for="one in shown(title, reports)" :key="one.id" class="card">
              <ReportRow :report="one" />
              <p v-if="one.trouble" class="trouble"><Icon name="alert" :size="18" />{{ one.trouble }}</p>
              <div v-if="one.draft || hasLost(one)" class="keys">
                <button v-if="hasLost(one)" type="button" class="key" @click="attempt(() => takeAgain(one))">
                  <Icon name="camera" />Take it again
                </button>
                <a v-else class="key" :href="'/fill/' + one.id">Continue</a>
                <button v-if="one.draft" type="button" class="link" @click="leaving = one">Throw away</button>
              </div>
            </div>
          </div>
          <button v-if="shown(title, reports).length < reports.length" type="button" class="link" @click="showAll(title, $event)">
            Show {{ reports.length - MOST }} more
          </button>
          <button v-if="title === 'Waiting' && !joinAgain" type="button" class="link" @click="send">Try to send now</button>
        </section>

        <p v-if="kept.length" class="words">
          <template v-if="allSent">
            Everything you have saved is on the server. A copy stays here until the event is over and backed up.
          </template>
          <template v-else>
            Everything here is stored on this phone. It sends itself while the app is open and has signal, reports first and then photos.
          </template>
        </p>
      </div>

      <section ref="phone" class="card phone" aria-label="This phone">
        <h2>This phone</h2>
        <p v-if="!isRenaming" class="who">
          <span>Scout: <b>{{ name }}</b></span>
          <button type="button" class="link" @click="askName(true)">Change name</button>
        </p>
        <template v-else>
          <p>Reports that are saved keep the name they have.</p>
          <JoinForm :rename="rename" action="Change name" @joined="renamed" />
          <button type="button" class="link" @click="askName(false)">Keep {{ name }}</button>
        </template>
        <h3>Ready for no signal</h3>
        <ReadyList :points="points" />
        <small>App build {{ build }}. {{ forms }}.</small>
      </section>
    </div>
  </main>

  <Sheet v-if="leaving" :title="leaving.report ? 'Throw this change away?' : 'Throw this report away?'" @close="leaving = null">
    <p v-if="leaving.report">The report stays as you saved it.</p>
    <p v-else>Its answers and photos are only on this phone, and nobody can bring them back.</p>
    <button type="button" class="key" @click="throwAway">Throw it away</button>
    <button type="button" class="link" @click="leaving = null">Keep it</button>
  </Sheet>
</template>

<style scoped>
.page {
  display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; width: 100%; max-width: var(--screen); margin-inline: auto;
  padding: 4px 10px 14px;
}
.list, .group, .join, .phone { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; align-content: start; }
.group, .phone { gap: 6px; }
.join { gap: 8px; }
.words, .group > h2 { padding: 0 2px; }
.words { color: var(--soft); }
h2 small { margin-inline-start: 4px; }
.reports { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 8px; }
.reports .card { padding-block: 6px; }
.trouble { display: flex; gap: 6px; padding-bottom: 4px; }
.trouble .icon { flex: none; margin-top: 2px; color: var(--wrong); }
.keys { flex-wrap: nowrap; align-items: center; gap: 16px; padding-bottom: 4px; }
.group > .link { justify-self: start; }

.who { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-block: -4px; }
.phone > .link { justify-self: center; }
.phone > small { overflow-wrap: anywhere; }

@media (min-width: 900px) {
  .page { grid-template-columns: minmax(0, 1fr) 360px; align-items: start; }
}
</style>
