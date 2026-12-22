// The sidebar's list choices and ordering. No Herdr imports, so node can test it.
export const SORTS = [
  { id: "listed", label: "Listed", dir: "asc", dirs: { asc: "Top to bottom", desc: "Bottom to top" } },
  { id: "status", label: "Status", dir: "desc", dirs: { desc: "Needs you first", asc: "Idle first" } },
  { id: "recent", label: "Recent", dir: "desc", dirs: { desc: "Newest first", asc: "Oldest first" } },
  { id: "name", label: "Name", dir: "asc", dirs: { asc: "A to Z", desc: "Z to A" } },
];
export const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

export function viewOf(saved, foldedByLayout = false) {
  const s = saved && typeof saved === "object" ? saved : {};
  return {
    sort: pick(s.sort, SORTS.map((x) => x.id), "listed"),
    dir: Object.fromEntries(SORTS.map((x) => [x.id, pick(s.dir?.[x.id], ["asc", "desc"], x.dir)])),
    spaces: pick(s.spaces, ["yours", "needs"], "yours"),
    idle: pick(s.idle, ["show", "hide"], "show"),
    empty: pick(s.empty, ["show", "hide"], "show"),
    helpers: pick(s.helpers, ["show", "fold"], foldedByLayout ? "fold" : "show"),
  };
}

// items: [{agent, state}], state counting the agent's helpers. Keeps each space's agents together,
// in the spaces' drawn order; ties keep Herdr's order. Hiding idle agents keeps focused and pinned ones.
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
    .sort((x, y) => at.space(x.item.agent) - at.space(y.item.agent) || sign * by(x.item, y.item) || x.n - y.n)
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

// "needs" moves a checkout and its worktrees up when any of them holds something that needs you.
export function arrangeSpaces(rows, view, needs) {
  if (view.spaces !== "needs") return rows;
  const hot = (unit) => unit.some((r) => needs.has(r.w.id));
  const all = units(rows);
  return [...all.filter(hot), ...all.filter((u) => !hot(u))].flat();
}

// Hiding spaces without agents keeps the active space, and a checkout whose worktree stays.
export function withAgents(rows, view, busy) {
  if (view.empty !== "hide") return rows;
  const kept = (r) => busy.has(r.w.id) || r.w.active;
  return units(rows).flatMap((unit) => unit.filter((r, i) => kept(r) || (i === 0 && unit.some(kept))));
}
