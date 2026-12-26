// Keeps the screen of the phone on while somebody fills in a report. Many phones go dark after half a minute without a touch, and whoever
// has to unlock one does not see the robot.
import { onBeforeUnmount, watch } from "vue";

export function stayOn(isWanted: () => boolean): void {
  const leaving = new AbortController(), { signal } = leaving;
  let lock: WakeLockSentinel | null = null, looks = Promise.resolve();

  /**
   * One look after the other, or a lock could be forgotten. While another app is in front, the browser lets go by itself. And some only say
   * yes right after a tap. When a phone never does, nobody has to know.
   */
  function look(): void {
    looks = looks.then(async () => {
      if (signal.aborted || !isWanted() || document.hidden) await lock?.release();
      else if (lock?.released !== false) lock = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null;
    });
  }
  watch(isWanted, look, { immediate: true });
  for (const type of ["visibilitychange", "click"]) document.addEventListener(type, look, { signal });
  onBeforeUnmount(() => {
    leaving.abort();
    look();
  });
}
