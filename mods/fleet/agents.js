import { agents, hc, setShared, shared } from "herdr";
import { agentNotices, lastWords } from "./model.js";

export const AGENTS = { turn: 0 };
// What each agent said last, by its address and when its state changed.
const words = new Map();
const HISTORY_LINES = 200;
const SETTLE_MS = 1000; // for the terminal to draw the end of the message

const waiting = () => agentNotices(agents(), shared("fleet.agentsRead") ?? {});

export const agentList = () => waiting().map((n) => {
  const lines = words.get(n.id) ?? [];
  return { ...n, detail: (lines.at(-1) ?? "").replace(/^• /, ""), updates: [{ by: n.by, kind: n.loud ? "is waiting for you" : "finished", at: n.at, lines }] };
});

// Reads the terminal of each agent that has just finished or stopped to ask.
export async function readAgents() {
  const list = waiting();
  const ids = new Set(list.map((n) => n.id));
  for (const id of words.keys()) if (!ids.has(id)) words.delete(id);
  await Promise.all(list.filter((n) => !words.has(n.id) && Date.now() - n.at > SETTLE_MS).map(async (n) => {
    words.set(n.id, []);
    const r = await hc(["read", n.address, "--lines", String(HISTORY_LINES)]).catch(() => null);
    if (r?.code !== 0) return;
    words.set(n.id, lastWords(r.stdout, n.loud));
    AGENTS.turn++;
  }));
}

export function dismissAgents(items) {
  const now = new Set(agents().map((a) => a.address));
  const kept = Object.entries(shared("fleet.agentsRead") ?? {}).filter(([address]) => now.has(address));
  setShared("fleet.agentsRead", { ...Object.fromEntries(kept), ...Object.fromEntries(items.map((n) => [n.address, n.id])) });
  AGENTS.turn++;
}
