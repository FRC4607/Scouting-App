// The list "Ready for no signal" in words, with one sentence of help for each point that is missing.
import { computed, ref, watch } from "vue";
import { list } from "../../shared/text.ts";
import { bundle, online, outdated, ready, session } from "../phone/bundle.ts";
import { build } from "../phone/update.ts";
import { noSchedule } from "./lookup.ts";

/**
 * iPhones and iPads give the app on the home screen a storage of its own, so there it matters where somebody joins.
 * An iPad says that it is a Mac. No Mac has a screen that feels more than one finger.
 */
export const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export interface Point {
  words: string;
  isDone: boolean;
  help: string; // what to do when it is missing
  matters: boolean; // for the Scout screen, which only speaks up when something can go wrong
}

/** A phone needs some seconds to store everything and to look. Until then, what is missing may only be on its way. */
const LOOKING = 5000; // ms
export const hasLooked = ref(false);
watch(session, now => {
  if (now === "ready") setTimeout(() => { hasLooked.value = true; }, LOOKING);
}, { immediate: true });

export const points = computed<Point[]>(() => [
  {
    words: "App stored on this phone",
    isDone: ready.value.app,
    help: build === "dev"
      ? "This is the version for development, and it is never stored."
      : "It is still loading. Keep the app open with signal for a minute.",
    matters: build !== "dev",
  },
  {
    words: "Forms stored",
    isDone: ready.value.forms,
    help: outdated.value.length
      ? "The newest version of " + list(outdated.value) + " needs a newer app. It loads by itself, and the Scout screen says when it is here."
      : "They are not on this phone yet. Check the signal, and that the phone is not full.",
    matters: !outdated.value.length, // the Scout screen says that anyway
  },
  {
    words: "Schedule and teams stored",
    isDone: ready.value.schedule,
    help: bundle.value?.event?.matches.length
      ? "They are those of an event that is over. The next ones come by themselves as soon as an admin has chosen the event."
      : noSchedule.value + (online.value ? " It comes by itself as soon as an admin has loaded it." : ""),
    matters: false, // nor can a scout do anything about it
  },
  {
    words: "App on the home screen",
    isDone: ready.value.installed,
    help: isApple
      ? "Tap the Share button and then Add to Home Screen. Open the app from there and join once more."
      : "Open the menu of the browser and tap Install app or Add to Home screen.",
    matters: isApple,
  },
  {
    words: "Room for photos",
    isDone: ready.value.space,
    help: "This phone is almost full. Delete something else on it, so that photos fit. Reports still do.",
    matters: true,
  },
]);
