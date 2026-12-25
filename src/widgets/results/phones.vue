<script setup lang="ts">
// Phones that hold reports nobody else has, and phones nobody has heard of for long. Somebody has to take them to a signal.
import { computed, inject } from "vue";
import { ago } from "../../app/common/times.ts";
import { phonesToFind, timeOf, type Phone } from "../../app/results/board.ts";
import { ON_PAGE } from "../../app/results/onPage.ts";
import { Icon } from "../../app/style/icons.ts";
import { count } from "../../shared/text.ts";
import type { Item } from "../../shared/types.ts";

defineProps<{ item: Item }>();
const onPage = inject(ON_PAGE)!, phones = computed(() => phonesToFind(onPage));

const CURRENT = 15 * 60_000; // ms; an app that is open talks to the server every five minutes
const isSilent = ({ seenAt }: Phone) => onPage.asOf - Date.parse(seenAt) > CURRENT;
const holds = ({ waiting, likely, unfinished }: Phone) => [
  waiting && count(waiting, "report or photo", "reports and photos") + " not sent yet",
  likely && count(likely, "report") + " most likely on it",
  unfinished && count(unfinished, "report") + " not finished",
].filter(Boolean).join(", ") || "Nothing was waiting then";
</script>

<template>
  <p v-if="!onPage.isAdmin">Only admins see this.</p>
  <div v-else class="stack">
    <p v-if="!phones.found.length" class="done"><Icon name="check" />Every phone has sent what it had.</p>
    <ul v-else class="rows">
      <li v-for="phone in phones.found" :key="phone.name + phone.seenAt">
        <b>{{ phone.name }}</b>
        <span v-if="isSilent(phone)" class="state silent">
          <Icon name="wifioff" :size="16" />Silent since {{ timeOf(phone.seenAt, onPage.asOf) }}
        </span>
        <span v-else class="state"><Icon name="phone" :size="16" />Seen {{ ago(phone.seenAt, onPage.asOf) }}</span>
        <small>{{ holds(phone) }}</small>
      </li>
    </ul>
    <small v-if="phones.off">
      {{ count(phones.off, "phone has", "phones have") }} been off since yesterday or longer, and nothing was waiting there.
    </small>
  </div>
</template>

<style scoped>
.stack, p { margin-top: 0; }
.done { display: flex; gap: 6px; font-weight: 600; }
li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 10px; }
.state {
  display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border: var(--edge) solid var(--line); border-radius: 99px;
  font-size: max(13px, .86em); font-weight: 650;
}
.silent { border-color: var(--ink); background: var(--ink); color: var(--panel); }
small { flex-basis: 100%; }
</style>
