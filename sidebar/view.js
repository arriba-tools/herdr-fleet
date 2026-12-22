// The sidebar's list choices and ordering. No Herdr imports, so node can test it.
export const LAYOUTS = [["list", "List"], ["compact", "Compact"], ["status", "Status"], ["tiles", "Tiles"]];
export const SORTS = [
  { id: "listed", label: "Listed", dir: "asc", dirs: { asc: "Top to bottom", desc: "Bottom to top" } },
  { id: "status", label: "Status", dir: "desc", dirs: { desc: "Needs you first", asc: "Idle first" } },
  { id: "recent", label: "Recent", dir: "desc", dirs: { desc: "Newest first", asc: "Oldest first" } },
  { id: "name", label: "Name", dir: "asc", dirs: { asc: "A to Z", desc: "Z to A" } },
];
export const SPACE_SORTS = [["yours", "Your order"], ["needs", "Needs you first"], ["recent", "Recent activity"], ["name", "Name"], ["busiest", "Busiest"]];
export const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
export const GROUP_RANK = { blocked: 4, done: 3, working: 2, recent: 1.5, idle: 1 };
export const RECENT_IDLE = 4 * 3600000;

// Status layout: an idle agent that stopped within 4 hours moves to its own group, "recent".
export function markRecent(items, now, sinceOf, within = RECENT_IDLE) {
  for (const i of items) {
    const since = sinceOf(i.agent);
    if ((i.state ?? "idle") === "idle" && since > 0 && now - since < within) i.state = "recent";
  }
  return items;
}

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

export function viewOf(saved, foldedByLayout = false) {
  const s = saved && typeof saved === "object" ? saved : {};
  return {
    layout: pick(s.layout, LAYOUTS.map(([id]) => id), "list"),
    sort: pick(s.sort, SORTS.map((x) => x.id), "listed"),
    dir: Object.fromEntries(SORTS.map((x) => [x.id, pick(s.dir?.[x.id], ["asc", "desc"], x.dir)])),
    spaces: pick(s.spaces, SPACE_SORTS.map(([id]) => id), "yours"),
    idle: pick(s.idle, ["show", "hide"], "show"),
    empty: pick(s.empty, ["show", "hide"], "show"),
    helpers: pick(s.helpers, ["show", "fold"], foldedByLayout ? "fold" : "show"),
  };
}

// items: [{agent, state}], state counting the agent's helpers. at.group keeps a group's agents
// together (a space, or a status); within it the chosen sort, and ties keep Herdr's order.
// Hiding idle agents keeps focused and pinned ones.
export function arrangeAgents(items, view, at) {
  const kept = view.idle === "hide" ? items.filter((i) => i.state !== "idle" || i.agent.focused || i.agent.pinned) : items;
  const sign = view.dir[view.sort] === "desc" ? -1 : 1;
  const by = {
    listed: (x, y) => at.index(x.agent) - at.index(y.agent),
    status: (x, y) => (RANK[x.state] ?? 0) - (RANK[y.state] ?? 0) || at.changed(y.agent) - at.changed(x.agent),
    recent: (x, y) => at.changed(x.agent) - at.changed(y.agent),
    name: (x, y) => at.name(x.agent).localeCompare(at.name(y.agent), undefined, { numeric: true, sensitivity: "base" }),
  }[view.sort];
  return kept.map((item, n) => ({ item, n }))
    .sort((x, y) => at.group(x.item) - at.group(y.item) || sign * by(x.item, y.item) || x.n - y.n)
    .map(({ item }) => item);
}

// rows: the space list's rows, each worktree (tree: true) right after its checkout.
function units(rows) {
  const out = [];
  for (const r of rows) {
    if (r.tree && out.length) out.at(-1).push(r);
    else out.push([r]);
  }
  return out;
}

// A checkout moves with its worktrees. stats: space id -> {need, recent, working, agents}.
export function arrangeSpaces(rows, view, stats) {
  if (view.spaces === "yours") return rows;
  const sum = (unit, key) => unit.reduce((n, r) => n + (stats.get(r.w.id)?.[key] ?? 0), 0);
  const latest = (unit) => Math.max(0, ...unit.map((r) => stats.get(r.w.id)?.recent ?? 0));
  const by = {
    needs: (x, y) => (sum(y, "need") > 0) - (sum(x, "need") > 0),
    recent: (x, y) => latest(y) - latest(x),
    name: (x, y) => x[0].w.name.localeCompare(y[0].w.name, undefined, { numeric: true, sensitivity: "base" }),
    busiest: (x, y) => sum(y, "working") - sum(x, "working") || sum(y, "agents") - sum(x, "agents"),
  }[view.spaces];
  return units(rows).map((unit, n) => ({ unit, n })).sort((x, y) => by(x.unit, y.unit) || x.n - y.n).flatMap(({ unit }) => unit);
}

// Hiding spaces without agents keeps the active space, and a checkout whose worktree stays.
export function withAgents(rows, view, busy) {
  if (view.empty !== "hide") return rows;
  const kept = (r) => busy.has(r.w.id) || r.w.active;
  return units(rows).flatMap((unit) => unit.filter((r, i) => kept(r) || (i === 0 && unit.some(kept))));
}
