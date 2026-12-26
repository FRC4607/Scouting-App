<script setup lang="ts">
// Is everything saved, and what went wrong.
import { computed, useTemplateRef } from "vue";
import type { LookedAside } from "../../shared/api.ts";
import Outcome from "../common/Outcome.vue";
import { change, now, status } from "../common/status.ts";
import { moment } from "../common/times.ts";
import { useWork } from "../common/work.ts";
import { inGB, serverProblem } from "./rightNow.ts";

const backup = computed(() => status.value!.backup);
const aside = computed(() => status.value!.aside);

const { busy, outcome, run, tell } = useWork(useTemplateRef<HTMLElement>("title"));
/** Only up to the newest one on this page. What comes in meanwhile stays in the list. */
async function haveLooked() {
  const seen: LookedAside = { upTo: aside.value[0]!.id };
  if (await run(async () => { await change("PUT", "/api/admin/aside", seen); })) tell("Done. The server keeps what was in the list.");
}
const at = (time: string | null) => (time ? moment(time, now.value) : "none yet");
</script>

<template>
  <div class="card stack">
    <h3>Backup</h3>
    <p v-if="!backup">Development makes no backup.</p>
    <template v-else>
      <dl>
        <div><dt>Last backup</dt><dd>{{ at(backup.at) }}</dd></div>
        <div><dt>Last copy on the second machine</dt><dd>{{ at(backup.copiedAt) }}</dd></div>
        <div v-if="status!.room !== null"><dt>Room left on the server</dt><dd>{{ inGB(status!.room) }}</dd></div>
      </dl>
      <p v-if="serverProblem(status!)">Whoever runs the server finds in its README what can be deleted when the disk is full.</p>
      <Outcome v-if="backup.problem" :outcome="{ good: false, text: backup.problem }" />
      <p><small>
        The server saves everything every night at 3 and soon after a form is published.
        Phones keep their reports until the second machine has them.
      </small></p>
    </template>
  </div>

  <div class="card stack">
    <h3 ref="title" tabindex="-1">Uploads set aside</h3>
    <p v-if="!aside.length">None. The server could take everything as it was sent.</p>
    <template v-else>
      <p>
        The server could not take what is in this list as it was sent. It keeps it, but does not count it in the results.
        When it is a report, open it on that phone and save it again. Then it is sent once more.
        When it is a form that your team has used, download it. Open that form under Forms and screens, or add one that is still empty.
        Choose History there, then Open a file, and publish it. Then its reports are in the tables.
      </p>
      <ul class="rows">
        <li v-for="upload in aside" :key="upload.id">
          <b>{{ upload.what }}</b> <span>{{ upload.why }}</span> <small class="under">{{ moment(upload.at, now) }}</small>
          <a class="link" :href="'/api/admin/aside/' + upload.id" :aria-label="'Download it as it was sent, upload ' + upload.id" download>
            Download it as it was sent
          </a>
        </li>
      </ul>
      <button type="button" class="key" :aria-disabled="busy" @click="haveLooked">{{ busy ? "One moment" : "I have looked at them" }}</button>
    </template>
    <Outcome :outcome="outcome" />
  </div>
</template>

<style scoped>
dl { display: grid; gap: 6px; margin: 0; }
dl > div { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 16px; }
dd { margin: 0; font-weight: 650; }
.key { justify-self: start; }
</style>
