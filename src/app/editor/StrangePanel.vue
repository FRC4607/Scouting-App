<script setup lang="ts">
// The picked question or tile is of a type that this app does not know: from a newer app, or from a file. It can only be removed here.
import { inject } from "vue";
import { Icon } from "../style/icons.ts";
import { EDITING } from "./editing.ts";
import PanelHead from "./PanelHead.vue";
import { takeOff } from "./takeOff.ts";

const editing = inject(EDITING)!, { id, type, label } = editing.item.value!, name = label || type;
</script>

<template>
  <PanelHead :title="name" />
  <div class="screen-body stack">
    <p>This app does not know the type {{ type }}. Update the app, or remove this part.</p>
    <button type="button" class="key" :aria-label="'Remove ' + name" @click="takeOff(editing, id, name, $event)">
      <Icon name="archive" :size="18" />Remove
    </button>
  </div>
</template>
