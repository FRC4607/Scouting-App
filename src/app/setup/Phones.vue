<script setup lang="ts">
// Every phone and laptop that may talk to the server, what is still only on it, and personal links for new admins.
import { computed, ref, useTemplateRef } from "vue";
import { LENT_HOURS, type Device, type Invite, type InviteLink, type Lend } from "../../shared/api.ts";
import { CURRENT } from "../../shared/coverage.ts";
import { count, isSame } from "../../shared/text.ts";
import Ask from "../common/Ask.vue";
import Outcome from "../common/Outcome.vue";
import { change, isForGood, load, now, status } from "../common/status.ts";
import { ago, clockOf } from "../common/times.ts";
import { focusIfLost, focusOn, useWork } from "../common/work.ts";
import { call } from "../phone/api.ts";
import { bundle } from "../phone/bundle.ts";
import Copy from "./Copy.vue";
import { isBehind, oldForms } from "./rightNow.ts";

/** Also for a link that nobody has opened. */
const remove = ({ id }: Device) => change("DELETE", "/api/admin/devices/" + id);

/* ---------- phones and laptops ---------- */

const FEW = 8; // phones in the list before somebody asks for all of them
const isShort = ref(true);
const open = ({ waiting, unfinished }: Device) => waiting + unfinished; // what somebody has to look after
/** Those that still hold something come first, then the admins. A link nobody has opened is no phone yet. */
const devices = computed(() => status.value!.devices.filter(device => device.joinedAt).sort((a, b) => open(b) - open(a)));
const shown = computed(() => (isShort.value ? devices.value.filter((device, n) => n < FEW || open(device)) : devices.value));

const isMine = (device: Device) => device.id === bundle.value?.me.device;
const untilOf = ({ adminUntil }: Device) => (adminUntil ? " until " + clockOf(new Date(adminUntil)) : "");
const marksOf = (device: Device) => [device.admin && "Admin" + untilOf(device), isMine(device) && "This device"].filter(mark => mark !== false);

/** A phone says at every contact what it holds. What it has saved since then nobody knows, so nobody may read that nothing waits on it. */
function stateOf(device: Device): string {
  const { seenAt, waiting, unfinished } = device, isCurrent = now.value - Date.parse(seenAt!) < CURRENT; // whoever has joined was seen
  const held = [
    waiting && count(waiting, "report or photo was", "reports and photos were") + " not sent yet",
    unfinished && count(unfinished, "report is", "reports are") + " not finished",
  ].filter(Boolean).join(" and ") || (isCurrent ? "nothing waited on it then" : "");
  const seen = "Seen " + ago(seenAt!, now.value) + (held && ", " + held) + ".";
  if (isCurrent) return seen;
  const old = isBehind(device, status.value!) ? " It still has " + oldForms(status.value!, now.value) : "";
  return seen + " What it has saved since then is not known." + old;
}

const { outcome, tell } = useWork(useTemplateRef<HTMLElement>("title"));
async function signOut(device: Device) {
  await remove(device);
  tell(device.name + " is off the list.");
}

/* ---------- a shared tablet ---------- */

const isLent = (device: Device) => device.adminUntil !== null;
const scouts = computed(() => devices.value.filter(device => !device.admin)), tablet = ref("");
/** Whoever had to take another phone is there twice, and the one that is lost must not become an admin. */
const nameOn = ({ name, seenAt }: Device) =>
  (scouts.value.filter(other => isSame(other.name, name)).length > 1 ? name + ", seen " + ago(seenAt!, now.value) : name);
/** The device in the hand never, and with borrowed rights no other admin. */
const canRemove = (device: Device) => !isMine(device) && (isForGood.value || !device.admin || isLent(device));
const { busy: isLending, outcome: lent, run: runLend } = useWork();
const setRights = (id: string, lend: boolean) => change("PUT", "/api/admin/devices/" + id, { lend } satisfies Lend);

const lend = () => runLend(async () => {
  const { name } = devices.value.find(({ id }) => id === tablet.value) ?? {};
  if (!name) throw new Error("Choose a device first.");
  await setRights(tablet.value, true);
  tablet.value = "";
  return name + " is an admin for " + LENT_HOURS + " hours. It shows there when the app is opened again.";
});
async function endRights({ id, name }: Device) {
  await setRights(id, false);
  tell(name + " is no admin any more.");
}

/* ---------- links for admins ---------- */

// A link turns one phone or laptop into an admin device. It is shown once, because the server forgets it.
const name = ref(""), made = ref<{ name: string; link: string } | null>(null);
const { busy, outcome: invited, run, tell: tellInvited } = useWork(useTemplateRef<HTMLElement>("inviteTitle"));
const sentence = useTemplateRef<HTMLElement>("sentence"), input = useTemplateRef<HTMLInputElement>("input");

const makeLink = () => run(async () => {
  const { reply } = await call<InviteLink>("POST", "/api/admin/invites", { name: name.value } satisfies Invite);
  made.value = { name: name.value.trim(), link: reply.link };
  name.value = "";
  void load();
  void focusIfLost(() => sentence.value);
});
function another() {
  made.value = null;
  void focusOn(() => input.value);
}

const unopened = computed(() => status.value!.devices.filter(device => !device.joinedAt));
async function takeBack(link: Device) {
  await remove(link);
  tellInvited("The link for " + link.name + " does not work any more.");
}
</script>

<template>
  <div class="card stack">
    <h3 ref="title" tabindex="-1">{{ count(devices.length, "phone or laptop", "phones and laptops") }}</h3>
    <Outcome :outcome="outcome" />
    <ul class="rows">
      <li v-for="device in shown" :key="device.id" class="device">
        <span>
          <b>{{ device.name }}</b> <template v-for="word in marksOf(device)" :key="word"><span class="pill">{{ word }}</span>{{ " " }}</template>
          <small class="under" :class="{ waits: open(device) }">{{ stateOf(device) }}</small>
        </span>
        <Ask
          v-if="isLent(device) && isForGood" label="End admin" :about="device.name" yes="End it" no="Leave it"
          :work="() => endRights(device)"
        >
          End the rights of {{ device.name }} now?
        </Ask>
        <Ask
          v-if="canRemove(device)" label="Remove" :about="device.name" :yes="'Remove ' + device.name" no="Keep it"
          :work="() => signOut(device)"
        >
          Remove {{ device.name }}? The device is signed out at once. What it has not sent stays on it until somebody joins there again.
        </Ask>
      </li>
    </ul>
    <button v-if="devices.length > shown.length || !isShort" type="button" class="link" @click="isShort = !isShort">
      {{ isShort ? "Show all " + devices.length : "Show fewer" }}
    </button>
  </div>

  <div v-if="isForGood" class="card stack">
    <h3 ref="inviteTitle" tabindex="-1">Invite an admin</h3>
    <p>Admins can change everything on this page. A personal link makes one phone or laptop an admin device. It works once, for three days.</p>
    <div v-if="made" class="stack">
      <p ref="sentence" tabindex="-1">Send this link to {{ made.name }} and to nobody else. It is shown only now.</p>
      <Copy :text="made.link" what="the link" />
      <button type="button" class="link" @click="another">Make another link</button>
    </div>
    <form v-else class="stack" novalidate @submit.prevent="makeLink">
      <label for="admin-name"><b>First name of the new admin</b></label>
      <div class="keys">
        <span class="field">
          <input id="admin-name" ref="input" v-model="name" type="text" maxlength="40" autocomplete="off" enterkeyhint="done">
        </span>
        <button type="submit" class="key" :aria-disabled="busy">{{ busy ? "One moment" : "Make a link" }}</button>
      </div>
    </form>
    <Outcome :outcome="invited" />

    <label for="lend"><b>Or make a shared tablet an admin for {{ LENT_HOURS }} hours</b></label>
    <div class="keys">
      <span class="field">
        <select id="lend" v-model="tablet">
          <option value="">Choose a device</option>
          <option v-for="device in scouts" :key="device.id" :value="device.id">{{ nameOn(device) }}</option>
        </select>
      </span>
      <button type="button" class="key" :aria-disabled="isLending" @click="lend">Make it an admin</button>
    </div>
    <Outcome :outcome="lent" />

    <template v-if="unopened.length">
      <h4>Links nobody has opened yet</h4>
      <ul class="rows">
        <li v-for="link in unopened" :key="link.id" class="unopened">
          <b>{{ link.name }}</b>
          <Ask label="Take back" :about="'the link for ' + link.name" yes="Take back the link" no="Keep it" :work="() => takeBack(link)">
            Take back the link for {{ link.name }}? It stops working at once.
          </Ask>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.device, .unopened { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 10px; }
.device > span { flex: 1 1 170px; min-width: 0; overflow-wrap: anywhere; }
.unopened b { min-width: 0; }
.device .pill { display: inline-block; max-width: 100%; white-space: normal; } /* large letters take two lines, or a button would lie over them */
:is(.device, .unopened) > .ask:has(.confirm) { flex-basis: 100%; }
.waits { color: var(--ink); font-weight: 650; }

.field { flex: 3 1 160px; }
.keys .key { flex: 1 1 110px; }
</style>
