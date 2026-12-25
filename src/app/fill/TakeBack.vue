<script setup lang="ts">
// The button for a saved report that should not count, for example because it was only a try. It asks first.
import { ref } from "vue";
import { attempt } from "../common/said.ts";
import Sheet from "../common/Sheet.vue";
import { takeBack } from "../phone/queue.ts";

const { id } = defineProps<{ id: string }>();
const emit = defineEmits<{ done: [] }>();

const isAsking = ref(false);
function yes() {
  isAsking.value = false;
  void attempt(async () => {
    await takeBack(id);
    emit("done");
  });
}
</script>

<template>
  <button type="button" class="key" @click="isAsking = true">Take it back</button>
  <Sheet v-if="isAsking" title="Take this report back?" @close="isAsking = false">
    <p>It stays on the server, but it does not count any more. Correct and save it when it should count again.</p>
    <button type="button" class="key" @click="yes">Take it back</button>
    <button type="button" class="link" @click="isAsking = false">Keep it</button>
  </Sheet>
</template>
