import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, terminals } from "herdr";

// Herdr's agent rows, grouped by space, keyed `space-<id>`. Sorting by where each space is drawn
// keeps a space's agents together and makes agent.next and agent.select follow the list.
export function agentsBySpace(list, t, rows) {
  const at = new Map(rows.map((r, i) => [r.w.id, i]));
  const out = new Map();
  list.rows(t, false, { order: (a) => at.get(a.space) ?? rows.length, out });
  return out;
}

// One child per space, so the list's scroll-to-active index still counts spaces.
export function nest(row, body) {
  if (!body?.length) return row;
  return v_flex().flex_none().child(row).child(v_flex().flex_none().pl(14).children(body));
}

// Every row the list marks "Needs you": agents, and helpers that are blocked or failed.
export function needsYou() {
  const listed = agents();
  const known = new Set(listed.map((a) => a.address));
  const blocked = new Set(listed.filter((a) => a.status === "blocked").map((a) => a.address));
  for (const k of terminals()) {
    if (k.parent && k.state === "live" && !known.has(k.address) && (k.status === "blocked" || k.status === "error")) blocked.add(k.address);
  }
  return blocked.size;
}

export function spacesTitle(t) {
  const needs = needsYou();
  return h_flex().gap(6).items_center().child("Spaces")
    .when(needs > 0, (el) => el.child(div().text_color(t.blocked).child(`${needs} ${needs === 1 ? "needs" : "need"} you`)));
}
