<script setup lang="ts">
// The first line of the editor: back to Setup, and the way to every form, every result screen and the look.
// A dot stands at those with changes that nobody has published yet.
import { computed, onMounted, ref, watch } from "vue";
import type { Doc } from "../../shared/types.ts";
import { status } from "../common/status.ts";
import { Icon, type IconName } from "../style/icons.ts";

const { slug, isChanged } = defineProps<{
  slug: string; // of the open one
  isChanged: boolean | null; // the open one, as it is at this moment. null: that is not known yet
}>();

const ICONS: Record<Doc["kind"], IconName> = { form: "list", page: "bars", look: "look" };
const tabs = computed(() => (status.value?.designs ?? []).map(({ slug: name, kind, title, changes }) => {
  const isOpen = name === slug, hasDot = isOpen && isChanged !== null ? isChanged : changes > 0;
  return { name, title: title || "No title yet", icon: ICONS[kind], isOpen, hasDot };
}));

const row = ref<HTMLElement>();
const showOpen = () => row.value?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" });
onMounted(showOpen);
watch(() => tabs.value.length, showOpen, { flush: "post" });
</script>

<template>
  <header class="top">
    <a :href="'/setup#design-' + slug" title="Back to Setup"><Icon name="left" :size="24" /></a>
    <nav ref="row" class="sideways" aria-label="Forms and screens">
      <a v-for="tab in tabs" :key="tab.name" :href="'/edit/' + tab.name" :aria-current="tab.isOpen ? 'page' : undefined">
        <Icon :name="tab.icon" :size="18" />{{ tab.title }}<i v-if="tab.hasDot"><span class="hidden-text">not published</span></i>
      </a>
    </nav>
  </header>
</template>

<style scoped>
.top { flex: none; display: flex; background: var(--ink); color: var(--panel); }
/* In the place of a scroll bar, a shade at each edge where there are more tabs. At the end of the row the ground scrolls over it. */
nav {
  --cover: var(--ink) 40%, transparent; --shade: color-mix(in srgb, var(--panel) 30%, transparent), transparent;
  flex: 1; display: flex; scrollbar-width: none; background-repeat: no-repeat; background-size: 40px 100%, 40px 100%, 20px 100%, 20px 100%;
  background-position: 0 0, 100% 0, 0 0, 100% 0; background-attachment: local, local, scroll, scroll;
  background-image: linear-gradient(to right, var(--cover)), linear-gradient(to left, var(--cover)),
    linear-gradient(to right, var(--shade)), linear-gradient(to left, var(--shade));
}
a {
  flex: none; display: flex; align-items: center; gap: 7px; min-width: 44px; min-height: 50px; padding: 0 12px;
  font-weight: 600; text-decoration: none; white-space: nowrap;
}
a:focus-visible { outline-color: var(--panel); outline-offset: -4px; }
nav a:not([aria-current]) { opacity: .8; }
[aria-current] { box-shadow: inset 0 -4px 0 var(--accent), inset 0 -6px 0 var(--panel); }
i {
  width: 9px; height: 9px; border-radius: 9px; background: var(--accent); box-shadow: 0 0 0 1.5px var(--panel);
  forced-color-adjust: none; /* or a contrast theme would paint it like the ground */
}
</style>
