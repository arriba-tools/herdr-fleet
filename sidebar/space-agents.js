import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, terminals, shared, setShared, layoutOptions } from "herdr";
import { SORTS, viewOf, arrangeAgents, arrangeSpaces, withAgents } from "./view.js";

export const MOD = "sheet-side-fleet";
const KEY = "spaces.view";

export const view = () => viewOf(shared(KEY), layoutOptions().helpers === "folded");
const save = (patch) => setShared(KEY, { ...(shared(KEY) ?? {}), ...patch });

function choices() {
  try {
    const value = JSON.parse(localStorage.getItem("helpers.folded") ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

// Rows marked "Needs you", by address, with the space each shows in: a helper shows under its
// topmost listed ancestor, which can be in another space than its own.
function blocked() {
  const listed = new Map(agents().map((a) => [a.address, a]));
  const all = terminals();
  const parentOf = new Map(all.map((k) => [k.address, k.parent]));
  const root = (address) => {
    let top = listed.get(address) ?? null;
    for (let p = parentOf.get(address), n = 0; p && n < 32; p = parentOf.get(p), n++) if (listed.has(p)) top = listed.get(p);
    return top;
  };
  const out = new Map();
  for (const a of listed.values()) if (a.status === "blocked") out.set(a.address, root(a.address)?.space);
  for (const k of all) {
    if (k.state !== "live" || !k.parent || listed.has(k.address) || (k.status !== "blocked" && k.status !== "error")) continue;
    const top = root(k.address);
    if (top) out.set(k.address, top.space);
  }
  return out;
}

// The spaces whose rows list an agent: each agent shows in its topmost listed ancestor's space.
function busySpaces() {
  const listed = new Map(agents().map((a) => [a.address, a]));
  const parentOf = new Map(terminals().map((k) => [k.address, k.parent]));
  const out = new Set();
  for (const a of listed.values()) {
    let top = a;
    for (let p = parentOf.get(a.address), n = 0; p && n < 32; p = parentOf.get(p), n++) if (listed.has(p)) top = listed.get(p);
    out.add(top.space);
  }
  return out;
}

// The rows to draw, and the machines that lost a row to hiding, so they don't offer "New space there".
export function spaceRows(all, v) {
  const rows = withAgents(arrangeSpaces(all, v, new Set(blocked().values())), v, busySpaces());
  const shown = new Set(rows);
  return { rows, hiddenOn: new Set(all.filter((r) => !shown.has(r)).map((r) => r.w.machine ?? null)) };
}

// Herdr's agent rows by space, keyed `space-<id>`, in the list's order, which agent.next and
// agent.select follow. Folding an agent leaves its helpers that need you in view.
export function agentsBySpace(list, t, rows, v) {
  const at = new Map(rows.map((r, i) => [r.w.id, i]));
  const order = new Map(agents().map((a, i) => [a.address, i]));
  const out = new Map();
  list.rows(t, false, {
    out,
    folded: v.helpers === "fold",
    arrange(top, changed, labels) {
      let names = null;
      const sorted = arrangeAgents(top, v, {
        space: (a) => at.get(a.space) ?? rows.length,
        index: (a) => order.get(a.address) ?? 0,
        changed: (a) => changed[a.address]?.at ?? 0,
        name: (a) => { names ??= labels(); const l = names.get(a.address); return l?.detail ?? l?.label ?? ""; },
      });
      top.splice(0, top.length, ...sorted);
    },
    needing: (kids) => kids.filter((k) => k.status === "blocked")
      .map((k, i, all) => ({ ...k, lines: [i === all.length - 1 ? "└" : "├"] })),
  });
  return out;
}

// One child per space, so the list's scroll-to-active index still counts spaces.
export function nest(row, body) {
  if (!body?.length) return row;
  return v_flex().flex_none().child(row).child(v_flex().flex_none().pl(14).children(body));
}

export function spacesTitle(t) {
  const needs = blocked().size;
  return h_flex().gap(6).items_center().child("Spaces")
    .when(needs > 0, (el) => el.child(div().text_color(t.blocked).child(`${needs} ${needs === 1 ? "needs" : "need"} you`)));
}

// Whether any agent's helpers are in view, by its own choice or the list's default.
export function anyOpen() {
  const fold = view().helpers === "fold";
  const picked = choices();
  const parents = new Set(terminals().filter((k) => k.parent && k.state === "live").map((k) => k.parent));
  return agents().some((a) => parents.has(a.address) && !(picked[a.address] ?? fold));
}

export function foldAll(fold) {
  localStorage.setItem("helpers.folded", "{}");
  save({ helpers: fold ? "fold" : "show" });
}

export const foldIcon = (open) => svg(`mods/${MOD}/${open ? "fold-all" : "unfold-all"}.svg`).size(15).flex_none();

// Under the heading, like Fleet's settings: each choice a segmented row under its label.
export function viewPanel(t) {
  const v = view();
  const rows = [
    ["Sort agents", v.sort, SORTS.map((s) => [s.id, s.label]), (id) => save({ sort: id })],
    ["Order", v.dir[v.sort], Object.entries(SORTS.find((s) => s.id === v.sort).dirs), (d) => save({ dir: { ...v.dir, [v.sort]: d } })],
    ["Spaces", v.spaces, [["yours", "Your order"], ["needs", "Needs you first"]], (id) => save({ spaces: id })],
    ["Idle agents", v.idle, [["show", "Show"], ["hide", "Hide"]], (id) => save({ idle: id })],
    ["Spaces without agents", v.empty, [["show", "Show"], ["hide", "Hide"]], (id) => save({ empty: id })],
  ];
  return v_flex().flex_none().mx(8).mb(6).p(8).gap(8).rounded(8).bg(t.background).border_1().border_color(t.border)
    .children(rows.map(([label, now, choices, pick]) => v_flex().gap(4)
      .child(div().text_size(11).text_color(t.dim).child(label))
      .child(h_flex().gap(2).p(2).rounded(6).bg(t.raised).children(choices.map(([id, name]) =>
        div().id(`view-${label}-${id}`).flex_1().min_w(0).h(22).flex().items_center().justify_center().rounded(4)
          .text_size(11.5).truncate().cursor_pointer()
          .text_color(now === id ? t.foreground : t.dim).when(now === id, (el) => el.bg(t.selected))
          .hover((x) => x.text_color(t.foreground))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { pick(id); cx.notify(); }).child(name))))));
}
