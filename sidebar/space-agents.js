import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, terminals, shared, setShared, layoutOptions } from "herdr";
import { SORTS, viewOf, arrangeAgents, arrangeSpaces } from "./view.js";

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

export function spaceRows(rows, v) {
  return arrangeSpaces(rows, v, new Set(blocked().values()));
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

export function viewMenu(t) {
  const v = view();
  const sort = SORTS.find((s) => s.id === v.sort);
  const head = (label) => div().px(8).pt(6).pb(3).text_size(11).text_color(t.dim).child(label);
  const item = (id, label, on, pick) => h_flex().id(id).h(28).px(8).gap(9).rounded(7).items_center()
    .text_color(t.foreground).cursor_pointer().hover((el) => el.bg(t.hover))
    .on_click((_e, cx) => { pick(); cx.notify(); })
    .child(div().flex_1().child(label))
    .when(on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(14).flex_none()));
  return v_flex().w_full().p(5).bg(t.popover).text_size(12.8)
    .child(head("Sort agents"))
    .children(SORTS.map((s) => item(`sort-${s.id}`, s.label, s.id === v.sort, () => save({ sort: s.id }))))
    .child(head("Order"))
    .children(Object.entries(sort.dirs).map(([d, label]) =>
      item(`dir-${d}`, label, v.dir[v.sort] === d, () => save({ dir: { ...v.dir, [v.sort]: d } }))))
    .child(head("Spaces"))
    .child(item("spaces-yours", "Your order", v.spaces === "yours", () => save({ spaces: "yours" })))
    .child(item("spaces-needs", "Needs you first", v.spaces === "needs", () => save({ spaces: "needs" })))
    .child(head("Show"))
    .child(item("show-idle", "Idle agents", v.idle === "show", () => save({ idle: v.idle === "show" ? "hide" : "show" })));
}
