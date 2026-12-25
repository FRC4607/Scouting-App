// What a screen reader gets from a page.
import type { Page } from "playwright-core";

interface Spoken {
  role: string;
  name: string;
  description: string;
  states: Record<string, unknown>;
}

/** The accessibility tree as Chrome gives it to screen readers, in reading order and without the parts they skip. */
export async function spokenOn(page: Page): Promise<Spoken[]> {
  const chrome = await page.context().newCDPSession(page);
  const { nodes } = await chrome.send("Accessibility.getFullAXTree");
  const byId = new Map(nodes.map(node => [node.nodeId, node]));
  const inOrder = (id: string): typeof nodes => {
    const node = byId.get(id)!;
    return [node, ...(node.childIds ?? []).filter(child => byId.has(child)).flatMap(inOrder)];
  };
  return inOrder(nodes[0]!.nodeId).filter(node => !node.ignored).map(node => ({
    role: String(node.role?.value ?? ""),
    name: String(node.name?.value ?? ""),
    description: String(node.description?.value ?? ""),
    states: Object.fromEntries((node.properties ?? []).map(property => [property.name, property.value.value])),
  }));
}
