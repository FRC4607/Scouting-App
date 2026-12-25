<script setup lang="ts">
// The top of a sheet: which robot, team or match it is about, and which form it is. What is not known yet is a line to fill in.
// It has the same height on all sheets that are printed together, whatever stands in it, because it is measured only once.
import { matchName, seatName } from "../../shared/schedule.ts";
import type { FormDoc, Version } from "../../shared/types.ts";
import type { Sheet } from "./stack.ts";

defineProps<{
  form: Version<FormDoc>;
  sheet: Sheet;
  page?: string; // "page 1 of 2", when a sheet needs more than one
}>();
</script>

<template>
  <header class="head">
    <div class="row place" :class="{ open: !sheet.seat }">
      <template v-if="form.doc.about !== 'team'">
        <b v-if="sheet.match" class="big name">{{ matchName(sheet.match, true) }}</b>
        <span v-else class="write">Match <i class="line" /></span>
      </template>
      <template v-if="form.doc.about !== 'match'">
        <b v-if="sheet.team" class="big">{{ sheet.team }}</b>
        <span v-else class="write team">Team <i class="line" /></span>
      </template>
      <template v-if="form.doc.about === 'robot'">
        <b v-if="sheet.seat" class="big seat">{{ seatName(sheet.seat).toUpperCase() }}</b>
        <template v-else>
          <span v-for="side in ['RED', 'BLUE']" :key="side" class="side">
            <b>{{ side }}</b><span v-for="n in 3" :key="n" class="tick">{{ n }}</span>
          </span>
        </template>
      </template>
    </div>
    <small class="row">
      <span class="name">{{ sheet.name }}</span>
      <span class="form"><b class="name">{{ form.doc.title }}</b>, version {{ form.number }}{{ page && ", " + page }}</span>
    </small>
    <div class="write">
      Scout <i class="line" />
      <span v-if="form.doc.about === 'robot'" class="tick away">Did not play</span>
    </div>
  </header>
</template>

<style scoped>
.head { display: grid; grid-template-columns: minmax(0, 1fr); gap: 3px; margin-bottom: 7px; padding-bottom: 5px; border-bottom: 2px solid; }
.row { display: flex; align-items: flex-end; justify-content: space-between; gap: 3px 14px; }
.place { justify-content: start; }
.open { flex-wrap: wrap; } /* the boxes to tick need a row of their own in a narrow column */

.big { flex: none; height: 28px; font: 700 27px/28px var(--display); }
.big.name { flex-shrink: 1; }
.seat { margin-left: auto; padding: 0 8px; border: 2px solid; line-height: 24px; }
.side { display: flex; gap: 8px; line-height: 20px; }

.write { flex: 1 1 100px; display: flex; align-items: flex-end; gap: 6px; }
.write .line { flex: 1; height: 24px; }
.team { flex-basis: 120px; }
.away { margin-left: 8px; }

.form { flex: none; display: flex; max-width: 60%; white-space: pre; }
.name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
