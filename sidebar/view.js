// The sidebar's list choices and ordering. No Herdr imports, so node can test it.
export const SORTS = [
  { id: "listed", label: "Listed", dir: "asc", dirs: { asc: "Top to bottom", desc: "Bottom to top" } },
  { id: "status", label: "Status", dir: "desc", dirs: { desc: "Needs you first", asc: "Idle first" } },
  { id: "recent", label: "Recent", dir: "desc", dirs: { desc: "Newest first", asc: "Oldest first" } },
  { id: "name", label: "Name", dir: "asc", dirs: { asc: "A to Z", desc: "Z to A" } },
];
export const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
export const GROUP_RANK = { blocked: 4, done: 3, working: 2, recent: 1.5, idle: 1 };
export const RECENT_IDLE = 4 * 3600000;

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

export function viewOf(saved, foldedByLayout = false) {
  const s = saved && typeof saved === "object" ? saved : {};
  return {
    sort: pick(s.sort, SORTS.map((x) => x.id), "listed"),
    dir: Object.fromEntries(SORTS.map((x) => [x.id, pick(s.dir?.[x.id], ["asc", "desc"], x.dir)])),
    idle: pick(s.idle, ["show", "hide"], "show"),
    helpers: pick(s.helpers, ["show", "fold"], foldedByLayout ? "fold" : "show"),
  };
}

// An idle agent that stopped within 4 hours moves to its own group, "recent".
export function markRecent(items, now, sinceOf, within = RECENT_IDLE) {
  for (const i of items) {
    const since = sinceOf(i.agent);
    if ((i.state ?? "idle") === "idle" && since > 0 && now - since < within) i.state = "recent";
  }
  return items;
}

// items: [{agent, state}], state counting the agent's helpers. at.group keeps a status group's
// agents together; within it the chosen sort, then for Status the newest change first, and ties
// keep Herdr's order. Hiding idle agents keeps focused and pinned ones.
export function arrangeAgents(items, view, at) {
  const kept = view.idle === "hide" ? items.filter((i) => i.state !== "idle" || i.agent.focused || i.agent.pinned) : items;
  const sign = view.dir[view.sort] === "desc" ? -1 : 1;
  const by = {
    listed: (x, y) => at.index(x.agent) - at.index(y.agent),
    status: (x, y) => (RANK[x.state] ?? 0) - (RANK[y.state] ?? 0),
    recent: (x, y) => at.changed(x.agent) - at.changed(y.agent),
    name: (x, y) => at.name(x.agent).localeCompare(at.name(y.agent), undefined, { numeric: true, sensitivity: "base" }),
  }[view.sort];
  const then = view.sort === "status" ? (x, y) => at.changed(y.agent) - at.changed(x.agent) : () => 0;
  return kept.map((item, n) => ({ item, n }))
    .sort((x, y) => at.group(x.item) - at.group(y.item) || sign * by(x.item, y.item) || then(x.item, y.item) || x.n - y.n)
    .map(({ item }) => item);
}
