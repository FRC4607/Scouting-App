<script setup lang="ts">
// What an admin and the lead scout do before, during and after an event, and what helps when something is wrong. Nobody has the README at an
// event, so this is a screen like all others and opens without signal. It can also be printed.
import { h, type FunctionalComponent } from "vue";
import ScreenHead from "../common/ScreenHead.vue";
import "../setup/setup.css"; // people come here from Setup, and it looks the same
import { DAYS, PLACES, TROUBLE } from "./words.ts";

/** One text with its links and its bold words, see words.ts. */
const Say: FunctionalComponent<{ text: string }> = ({ text }) => text.split(/(\[.+?\]|\*.+?\*)/).map(part => {
  const words = part.slice(1, -1);
  return part.startsWith("[") ? h("a", { href: PLACES[words] }, words) : part.startsWith("*") ? h("b", words) : part;
});
Say.props = ["text"];

const WRONG = "When something is wrong";
const idOf = (title: string) => title.toLowerCase().replaceAll(" ", "-");
const print = () => window.print();
</script>

<template>
  <ScreenHead title="An event, day by day" no-chip />
  <main class="screen-body guide">
    <div class="setup whole">
      <nav class="sideways" aria-label="This page">
        <!-- With a target the browser itself goes there, and the keyboard goes on from the title. -->
        <a v-for="title in [...Object.keys(DAYS), WRONG]" :key="title" :href="'#' + idOf(title)" target="_self">{{ title }}</a>
        <button type="button" class="link" @click="print">Print all of it</button>
      </nav>
      <div class="cards">
        <section v-for="(points, title) in DAYS" :key="title" class="card">
          <h2 :id="idOf(title)" tabindex="-1">{{ title }}</h2>
          <ul>
            <li v-for="text in points" :key="text"><Say :text="text" /></li>
          </ul>
        </section>
        <section class="card wide">
          <h2 :id="idOf(WRONG)" tabindex="-1">{{ WRONG }}</h2>
          <details v-for="(text, question) in TROUBLE" :key="question">
            <summary>{{ question }}</summary>
            <p><Say :text="text" /></p>
          </details>
        </section>
      </div>
    </div>
  </main>
</template>

<style scoped>
/* On a phone the links stand in one line that scrolls, so that the text begins right below. The last one can be pulled out of the shade. */
@media (max-width: 959.98px) {
  .guide nav {
    flex-wrap: nowrap; margin-inline: -10px; padding-inline: 12px 44px; scrollbar-width: none;
    mask-image: linear-gradient(to right, #000 calc(100% - 44px), transparent);
  }
  .guide nav > * { flex: none; outline-offset: -3px; }
}
@media (min-width: 960px) { .guide nav { overflow: visible; } }
h2 { scroll-margin: 12px; }
ul { display: grid; gap: 8px; padding-inline-start: 1.2em; list-style: disc; }
/* Room for a finger that moves no line. There is more of it below, so that a link never lies over the one in the line above it. */
:is(li, p) :deep(a) { margin-inline: -8px; padding: 8px 8px 16px; outline-offset: -8px; font-weight: 650; text-underline-offset: 3px; }
details { border-top: 1px solid var(--line); }
details p { padding-bottom: 12px; }
</style>

<style>
/* On paper: all of it and not only what is in sight, black on white, and nothing that can only be pressed. */
@media print {
  :root:has(.guide) {
    --ground: #fff !important; --panel: #fff !important; --ink: #000 !important; --line: #000 !important; --text: .8 !important;
    color-scheme: light !important;
  }
  .screen:has(.guide) { display: block; height: auto; }
  .screen:has(.guide) :is(nav, .lent, header small) { display: none; }
  .guide { overflow: visible; }
  .guide .cards { display: block; columns: 2; }
  .guide section { border: 0; }
  .guide :is(section:not(.wide), details) { break-inside: avoid; }
  .guide summary { min-height: 0; padding-block: 5px 0; }
  .guide details::details-content { content-visibility: visible; }
}
</style>
