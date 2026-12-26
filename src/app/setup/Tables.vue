<script setup lang="ts">
// Reports as tables: files for a spreadsheet, links that a spreadsheet reads by itself, and the way in for other programs.
import { computed, ref, useTemplateRef } from "vue";
import type { ChangeSettings, Status } from "../../shared/api.ts";
import { list } from "../../shared/text.ts";
import Ask from "../common/Ask.vue";
import Outcome from "../common/Outcome.vue";
import { change, isForGood, status } from "../common/status.ts";
import { saveFile, useWork } from "../common/work.ts";
import { fetchTable } from "../phone/api.ts";
import Copy from "./Copy.vue";
import { isMarked } from "./words.ts";

/** Also those that are off the phones, because their reports stay. One that was never published has no table yet. */
const forms = computed(() => status.value!.designs.filter(design => design.kind === "form" && design.versions));

/* ---------- files ---------- */

const picked = ref<string | null>(null); // null: the active event, also when that changes
const events = computed(() => status.value!.events);
const event = computed(() => picked.value ?? status.value!.event?.key ?? events.value[0]?.key ?? "");
const nameOf = (one: Status["events"][number]) => one.name + (isMarked(one) ? ", only practice" : "");
const addressOf = (slug: string) => "/export/" + slug + ".csv?event=" + encodeURIComponent(event.value);

const { busy, outcome, run } = useWork();
const save = (slug: string) => run(async () => {
  const name = slug + "-" + event.value + ".csv";
  saveFile(await fetchTable(addressOf(slug)), name);
  return "Saved as " + name + ".";
});

/* ---------- links ---------- */

// They work without signing in. The server cannot show the key in them a second time.
const key = ref("");
const linkTo = (slug: string) => location.origin + addressOf(slug) + "&key=" + key.value;
const changeKey = (exportKey: ChangeSettings["exportKey"]) => change("PUT", "/api/admin/settings", { exportKey } satisfies ChangeSettings);

async function makeLinks() {
  key.value = (await changeKey("new")).exportKey ?? "";
}
const { outcome: switchedOff, tell } = useWork(useTemplateRef<HTMLElement>("title"));
async function switchOff() {
  await changeKey("off");
  key.value = "";
  tell("All links are off now.");
}

/* ---------- other programs ---------- */

const tables = computed(() => forms.value.map(form => form.slug + "_reports"));
</script>

<template>
  <div class="card stack">
    <h3>Every report</h3>
    <p>Find a report, correct it or leave it out. What the scout has said is kept.</p>
    <div class="keys"><a class="key" href="/reports">All reports</a></div>
  </div>

  <div class="card stack">
    <h3>Files for a spreadsheet</h3>
    <label for="table-event"><b>Which event</b></label>
    <span class="field"><select id="table-event" :value="event" @change="picked = ($event.target as HTMLSelectElement).value">
      <option v-for="one in events" :key="one.key" :value="one.key">{{ nameOf(one) }}</option>
    </select></span>
    <p>Every report is a row, and every question a column. The names of the scouts are in it.</p>
    <div class="keys">
      <button v-for="form in forms" :key="form.slug" type="button" class="key" :aria-disabled="busy" @click="save(form.slug)">
        {{ form.title }} as CSV
      </button>
    </div>
    <Outcome :outcome="outcome" />
  </div>

  <div v-if="isForGood" class="card stack">
    <h3 ref="title" tabindex="-1">Links for a spreadsheet</h3>
    <p>A spreadsheet can read these links by itself and stays up to date. They work without signing in and leave out the names of the scouts.</p>
    <template v-if="key">
      <p><b>Copy what you need now. The links are shown only once.</b></p>
      <div v-for="{ slug, title } in forms" :key="slug" class="stack">
        <span>{{ title }}</span>
        <Copy :text="linkTo(slug)" :what="'the link for ' + title" />
      </div>
      <p><small>In Google Sheets, write =IMPORTDATA("the link") into a cell. In Excel, choose Data, then From Web.</small></p>
    </template>
    <div class="keys">
      <Ask label="Make new links" yes="Make new links" no="Not now" :work="makeLinks">
        Make new links? The ones that were made before stop working. Whoever has a link can read the tables.
      </Ask>
      <Ask v-if="status!.links" label="Switch all links off" yes="Switch them off" no="Keep them" :work="switchOff">
        Switch off all links that were ever made? Spreadsheets that read them get nothing new after that.
      </Ask>
    </div>
    <Outcome :outcome="switchedOff" />
  </div>

  <!-- Nothing secret stands here. -->
  <div class="card stack wide programs">
    <h3>Tableau, Excel and Python</h3>
    <p v-if="status!.tables.problem">{{ status!.tables.problem }}</p>
    <p>
      These programs can read the tables straight from the database, which is PostgreSQL. The tables are
      <b>{{ list(tables) }}</b>. They are read-only, so nothing can be broken there.
      Practice events are not in them.
    </p>
    <details>
      <summary>How to connect</summary>
      <dl>
        <dt>Server, port and database</dt>
        <dd>localhost, 5432 and scouting. This works on the server itself, and on a laptop with a tunnel to it.
          The README of the project says how to open one.</dd>
        <dt>User</dt><dd>tools</dd>
        <dt>Password</dt><dd>It is set on the server as TOOLS_PASSWORD. This page never shows it.</dd>
        <dt>Tableau</dt><dd>Connect, To a Server, PostgreSQL.</dd>
        <dt>Excel</dt><dd>Data, Get Data, From Database, From PostgreSQL Database.</dd>
        <dt>Python</dt>
        <dd>
          <code>pandas.<wbr>read_sql(<wbr>"select * from {{ tables[0] ?? "match_reports" }}", "postgresql://tools:<wbr>PASSWORD@<wbr>localhost/<wbr>scouting")</code>
        </dd>
      </dl>
    </details>
  </div>
</template>

<style scoped>
.programs b { overflow-wrap: anywhere; }
dl { margin: 0; }
dt { margin-top: 8px; font-weight: 650; }
dd { margin: 0; overflow-wrap: anywhere; }
code { font-size: max(13px, .9em); }
</style>
