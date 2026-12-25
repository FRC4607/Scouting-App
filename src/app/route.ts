// The address bar. Every screen has an address, links are ordinary <a href="/...">, and Back works.
import { ref } from "vue";

export const path = ref(location.pathname);

export function go(to: string): void {
  const here = location.pathname + location.search + location.hash;
  if (to !== here) history.pushState(null, "", to);
  path.value = location.pathname;
  scrollTo(0, 0);
}

addEventListener("popstate", () => { path.value = location.pathname; });

addEventListener("click", e => {
  const link = (e.target as Element).closest?.("a");
  const special = e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey;
  if (!link || special || !isScreen(link)) return;
  e.preventDefault();
  go(link.pathname + link.search + link.hash);
});

/** Downloads, pictures and links to other places are left to the browser. */
function isScreen(link: HTMLAnchorElement): boolean {
  if (link.origin !== location.origin || link.target || link.hasAttribute("download")) return false;
  return !/^\/(api|export)\//.test(link.pathname) && !/\.\w+$/.test(link.pathname);
}
