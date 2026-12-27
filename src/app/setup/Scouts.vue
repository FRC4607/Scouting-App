<script setup lang="ts">
// How scouts get in, and which robot each of them watches.
import { computed, ref, useTemplateRef } from "vue";
import type { ChangeSettings } from "../../shared/api.ts";
import { seatName, SEATS, sideOf } from "../../shared/schedule.ts";
import { isSame } from "../../shared/text.ts";
import type { Seat } from "../../shared/types.ts";
import Ask from "../common/Ask.vue";
import Outcome from "../common/Outcome.vue";
import { change, status } from "../common/status.ts";
import { useWork } from "../common/work.ts";

const address = location.host;

async function makeCode() {
  await change("PUT", "/api/admin/settings", { teamCode: "new" } satisfies ChangeSettings);
  return "This is the new code. Give it to everybody who still has to join.";
}

/* ---------- who watches which robot ---------- */

// A phone opens on the robot of its scout, and it knows the scout by the first name.
type Names = Partial<Record<Seat, string>>;
const typed = ref<Names>({}); // only the seats somebody has changed here, so all others follow the server
const nameOf = (seat: Seat) => typed.value[seat] ?? status.value!.seats[seat] ?? "";
const isChanged = computed(() => SEATS.some(seat => nameOf(seat).trim() !== (status.value!.seats[seat] ?? "")));

const joined = computed(() => status.value!.devices.filter(device => device.joinedAt).map(device => device.name));
/** Phones compare the names, so a nickname would not work. */
function hintFor(seat: Seat): string {
  const name = nameOf(seat).trim(), isMine = (other: string) => isSame(other, name);
  if (!name) return "";
  if (SEATS.filter(other => isMine(nameOf(other))).length > 1) return "is there twice";
  const phones = joined.value.filter(isMine).length;
  return phones > 1 ? phones + " phones have this name" : phones ? "" : "not joined yet";
}

const { busy, outcome, run, tell } = useWork(useTemplateRef<HTMLElement>("title"));
async function save() {
  const sent = { ...typed.value }, seats = Object.fromEntries(SEATS.map(seat => [seat, nameOf(seat).trim()]));
  const isSaved = await run(async () => { await change("PUT", "/api/admin/settings", { seats } satisfies ChangeSettings); });
  if (!isSaved) return;
  for (const seat of SEATS) if (typed.value[seat] === sent[seat]) delete typed.value[seat]; // what somebody has typed since then is not saved yet
  tell("Saved. Phones with signal have it within five minutes.");
}
function forget() {
  typed.value = {};
  tell("");
}
</script>

<template>
  <div class="card stack">
    <h3>Team code</h3>
    <div class="room"><p class="code">{{ status!.teamCode }}</p></div>
    <p>Scouts open <b class="address">{{ address }}</b> on their phone, then type this code and their first name.</p>
    <Ask label="Make a new code" yes="Make a new code" no="Keep this one" :work="makeCode">
      Make a new team code? The old one stops working at once. Phones that have joined stay joined.
    </Ask>
  </div>

  <form class="card stack" novalidate @submit.prevent="save">
    <h3 ref="title" tabindex="-1">Who watches which robot</h3>
    <p><small>Write each first name the way the scout typed it on the phone. The phone then opens on its robot.</small></p>
    <ul class="seats">
      <li v-for="seat in SEATS" :key="seat">
        <label :for="'seat-' + seat" class="pill" :class="sideOf(seat)">{{ seatName(seat) }}</label>
        <span class="field">
          <input
            :id="'seat-' + seat" type="text" maxlength="40" list="scouts-joined" autocomplete="off" :value="nameOf(seat)"
            :aria-describedby="'seat-hint-' + seat" @input="typed[seat] = ($event.target as HTMLInputElement).value"
          >
          <small :id="'seat-hint-' + seat">{{ hintFor(seat) }}</small>
        </span>
      </li>
    </ul>
    <datalist id="scouts-joined"><option v-for="name in new Set(joined)" :key="name" :value="name" /></datalist>
    <div v-if="isChanged" class="keys">
      <button type="submit" class="key" :aria-disabled="busy">{{ busy ? "One moment" : "Save names" }}</button>
      <button type="button" class="key" @click="forget()">Undo</button>
    </div>
    <Outcome :outcome="outcome" />
  </form>
</template>

<style scoped>
.room { container-type: inline-size; }
.code { font: 800 min(3em, 12cqi)/1.1 var(--display); letter-spacing: .04em; white-space: nowrap; } /* the widest letters fit, too */
.address { overflow-wrap: anywhere; }

.seats { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.field { flex: 1 1 min(8em, 100%); flex-wrap: wrap; min-width: 0; gap: 0 6px; }
.field input { flex: 1 1 5em; }
.field small:not(:empty) { flex: none; max-width: 100%; }
</style>
