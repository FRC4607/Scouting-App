<script setup lang="ts">
// The pits: every team as a hexagon, and a field for a team that is not on the list.
import { computed, ref } from "vue";
import { noEvent, pitForms, titleOf } from "../common/lookup.ts";
import { isDone, isElsewhere, pitsOf, progressOf, type Pit } from "../common/pits.ts";
import { startReport } from "../common/reports.ts";
import { attempt, complain } from "../common/said.ts";
import ScreenHead from "../common/ScreenHead.vue";
import { teamFrom } from "../common/typed.ts";
import { bundle } from "../phone/bundle.ts";
import { go } from "../route.ts";
import { Icon, type IconName } from "../style/icons.ts";

const { slug = "" } = defineProps<{ slug?: string }>(); // of another form about teams than the first one

const form = computed(() => pitForms.value.find(one => one.slug === slug) ?? pitForms.value[0]);
const pits = computed(() => (form.value ? pitsOf(form.value) : []));
const icons: Record<Pit["state"], IconName | null> = {
  "to do": null, "started": "pencil", "done": "check", "needs attention": "alert", "done on another phone": "check",
};

function open(pit: Pit) {
  if (pit.report) go("/fill/" + pit.report);
  else void attempt(() => startReport(form.value!, { team: pit.team, match: null, seat: null }));
}

const typed = ref("");
function openTyped() {
  const team = teamFrom(typed.value);
  if (!team) return complain(new Error("Type the team number."));
  open(pits.value.find(pit => pit.team === team) ?? { team, name: "", state: "to do", report: null });
}
</script>

<template>
  <ScreenHead title="Pits" />
  <main class="screen-body">
    <nav v-if="pitForms.length > 1" class="tabs" aria-label="Forms for the pits">
      <button
        v-for="(one, n) in pitForms" :key="one.id" type="button" :aria-current="one === form ? 'page' : undefined"
        @click="go(n ? '/pits/' + one.slug : '/pits')"
      >
        {{ titleOf(one) }}
      </button>
    </nav>

    <p v-if="!bundle?.event" class="words">{{ noEvent }}</p>
    <p v-else-if="!form" class="words">There is no form for the pits yet. An admin can publish one.</p>
    <template v-else>
      <p class="words">
        <template v-if="pits.length">{{ progressOf(pits) }}. Tap a team to start.</template>
        <template v-else>The list of teams is not here yet. Type the number of a team to start.</template>
      </p>
      <ul v-if="pits.length" role="list">
        <li v-for="pit in pits" :key="pit.team">
          <button
            type="button" :class="{ done: isDone(pit) && !isElsewhere(pit), others: isElsewhere(pit) }"
            :aria-label="[pit.team, pit.name].filter(Boolean).join(' ') + ', ' + pit.state" @click="open(pit)"
          >
            <span class="edge">
              <span class="hexagon">
                <b :class="{ long: pit.team.length > 5 }">{{ pit.team }}</b>
                <Icon v-if="icons[pit.state]" :name="icons[pit.state]!" :size="15" />
              </span>
            </span>
          </button>
        </li>
      </ul>
      <form class="card" @submit.prevent="openTyped">
        <label class="labeled">
          A team that is not on the list
          <span class="field">
            <input v-model="typed" name="team" type="text" maxlength="10" autocomplete="off" autocapitalize="characters" enterkeyhint="go">
          </span>
        </label>
        <button type="submit" class="key">Start</button>
      </form>
    </template>
  </main>
</template>

<style scoped>
.words { width: 100%; max-width: var(--screen); margin-inline: auto; padding: 2px 12px 8px; color: var(--soft); }
.tabs { margin-bottom: 8px; }
ul {
  /* 4em keeps the number inside for people who set their phone to larger letters. */
  display: grid; grid-template-columns: repeat(auto-fill, minmax(max(clamp(72px, 9vw, 104px), 4em), 1fr)); gap: 4px;
  width: 100%; max-width: var(--screen); margin: 0 auto; padding: 0 10px;
}

/* The button itself is not cut into shape. That would cut off the frame that shows where the keyboard is. */
ul button {
  display: block; width: 100%; aspect-ratio: 1 / 1.02; padding: 0; border: 0; background: none; cursor: pointer; touch-action: manipulation;
}
.edge, .hexagon { display: grid; height: 100%; clip-path: polygon(25% 3%, 75% 3%, 100% 50%, 75% 97%, 25% 97%, 0 50%); }
.edge { padding: calc(var(--edge) + 1px); background: var(--line); }
.hexagon { align-content: center; justify-items: center; gap: 1px; background: var(--panel); }
.done :is(.edge, .hexagon) { background: var(--ink); color: var(--panel); }
.others .edge { background: var(--ink); } /* only the frame is filled, because this phone has nothing about the team */
/* A contrast theme would paint the frame like the ground. */
@media (forced-colors: active) {
  :is(.edge, .hexagon) { forced-color-adjust: none; }
  .edge, .done .hexagon { background: ButtonText; color: ButtonFace; }
  .hexagon { background: ButtonFace; color: ButtonText; }
}
b { font: 700 1.25em/1 var(--display); }
.long { font-size: 1em; }

form { display: flex; align-items: end; gap: 8px; width: min(440px, 100% - 20px); margin: 12px auto 14px; }
label { flex: 1; min-width: 0; }
form .key { min-height: 48px; padding-inline: 18px; }
</style>
