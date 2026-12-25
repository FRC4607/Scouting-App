<script setup lang="ts">
// Everything on one page. The parts are the real ones, only the answers are made up.
import { reactive } from "vue";
import Bumper from "../../../../src/app/form/Bumper.vue";
import CountCheck from "../../../../src/app/form/CountCheck.vue";
import { Icon, icons, type IconName } from "../../../../src/app/style/icons.ts";
import Undo from "../../../../src/app/form/Undo.vue";
import type { Answers, Seat } from "../../../../src/shared/types.ts";
import { forms, looks } from "../../samples.ts";
import { bigPages, sections } from "./examples.ts";
import ExampleView from "./ExampleView.vue";

const bumpers: { team: string | null; name: string; match: string | null; seat: Seat | null; title: string; planned?: string }[] = [
  { team: "9980", name: "Bolt Brigade", match: "qm14", seat: "red2", title: "Match" },
  {
    team: "9980B", name: "The Bolt Brigade of the Upper Mississippi River Valley", match: "sf12m1", seat: "blue1", title: "Match",
    planned: "9974",
  },
  { team: "10234B", name: "Bolt Brigade B", match: "sf12m2", seat: "blue3", title: "Match", planned: "10234" },
  { team: "9974", name: "Prairie Bots", match: null, seat: null, title: "Pit" },
  { team: "10234", name: "Bolt Brigade", match: null, seat: null, title: "Subjective pit report" },
  { team: null, name: "", match: "f1m2", seat: null, title: "Ranking" },
  { team: null, name: "No team yet", match: "qm15", seat: "red3", title: "Subjective report" },
];

const doc = forms.eight.doc, questions = doc.pages[0]!.items;
const counts = reactive<Answers>(Object.fromEntries(questions.map((item, n) => [item.id, item.type === "yesno" ? n % 2 === 0 : n * 7])));
const untapped = questions.slice(0, 2).map(item => item.id);

const long = forms.eightlong.doc, longYesNo = long.pages[0]!.items[3]!.id;
</script>

<template>
  <main class="gallery">
    <h1>Widget gallery</h1>
    <p class="places"><a v-for="(look, name) in looks" :key="name" class="link" :href="'?look=' + name">{{ look.preset }}</a></p>

    <section id="blocks">
      <h2>Building blocks</h2>
      <div class="card blocks">
        <button type="button" class="main">Start scouting</button>
        <button type="button" class="main" disabled>Start scouting</button>
        <p>
          <button type="button" class="key">Key</button>
          <button type="button" class="key" aria-pressed="true">Pressed</button>
          <button type="button" class="key" disabled>Off</button>
          <button type="button" class="link">Link</button>
        </p>
        <p>
          <span class="chip ok"><Icon name="check" :size="16" />All sent</span>
          <span class="chip wait"><Icon name="wifioff" :size="16" />2 waiting</span>
          <span class="chip send"><Icon name="send" :size="16" />Sending 2</span>
          <span class="chip stop"><Icon name="alert" :size="16" />Join again to send</span>
        </p>
        <p><span class="pill red">Red 2</span> <span class="pill blue">Blue 1</span> <span class="pill">Pit</span> <small>Small words</small></p>
        <p>Žluťoučký kůň, 9980, “quotes” and ½</p>
        <p><Icon v-for="(_, name) in icons" :key="name" :name="name as IconName" /></p>
      </div>
    </section>

    <section id="bumper">
      <h2>Bumper</h2>
      <Bumper v-for="bumper in bumpers" :key="bumper.title + bumper.team" v-bind="bumper">
        <button v-if="bumper.seat" type="button" aria-label="Back"><Icon name="left" :size="26" /></button>
      </Bumper>
    </section>

    <section id="check">
      <h2>Check the counts</h2>
      <CountCheck :doc="doc" :answers="counts" :untapped="untapped" @answer="(question, value) => (counts[question] = value)" />
      <div class="undos">
        <Undo :doc="doc" :answers="counts" :taps="[]" />
        <Undo :doc="doc" :answers="counts" :taps="[[untapped[1]!, 6]]" />
        <Undo :doc="long" :answers="{ [longYesNo]: true }" :taps="[[longYesNo, false]]" />
      </div>
    </section>

    <section v-for="section in sections" :id="section.id" :key="section.id">
      <h2>{{ section.title }}</h2>
      <ExampleView v-for="example in section.examples" :key="example.name" :example="example" />
    </section>

    <section id="big">
      <h2>Big buttons</h2>
      <div class="frames"><ExampleView v-for="example in bigPages" :key="example.name" :example="example" /></div>
    </section>
  </main>
</template>

<style scoped>
.gallery { padding: 10px 0 40px; }
h1, h2, .places { max-width: 880px; margin-inline: auto; padding: 0 10px; }
h2 { margin-block: 26px 8px; }
.places { display: flex; gap: 16px; }
.blocks { display: grid; gap: 10px; margin: 0 10px; }
.blocks p, .undos { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.undos { padding: 10px; }
.undos > * { flex: 1 1 130px; max-width: 170px; min-width: 0; }
#bumper .bumper { margin-bottom: 8px; }
.frames { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); }
</style>
