import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, terminals, shared, setShared, layoutOptions, openOverlay } from "herdr";
import { SORTS, GROUP_RANK, viewOf, arrangeAgents, machineOf, markRecent } from "./view.js";

export const MOD = "sheet-side-fleet";
const KEY = "spaces.view";

export const view = () => viewOf(shared(KEY), layoutOptions().helpers === "folded");
const save = (patch) => setShared(KEY, { ...(shared(KEY) ?? {}), ...patch });
const stop = (_e, cx) => cx.stop_propagation();

// Each terminals() call copies every terminal. Herdr cuts off a render after 50 ms and shows
// "This view could not be re-rendered", so a render reads them once: render() calls newFrame().
let frame = null;
export const newFrame = () => { frame = null; };
export const allTerminals = () => (frame ??= terminals());

function choices() {
  try {
    const value = JSON.parse(localStorage.getItem("helpers.folded") ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

// Rows marked "Needs you": agents, and helpers that are blocked or failed under a listed agent.
function blocked() {
  const listed = new Map(agents().map((a) => [a.address, a]));
  const all = allTerminals();
  const parentOf = new Map(all.map((k) => [k.address, k.parent]));
  const underListed = (address) => {
    for (let p = parentOf.get(address), n = 0; p && n < 32; p = parentOf.get(p), n++) if (listed.has(p)) return true;
    return false;
  };
  const out = new Set([...listed.values()].filter((a) => a.status === "blocked").map((a) => a.address));
  for (const k of all) {
    if (k.state === "live" && k.parent && !listed.has(k.address) && (k.status === "blocked" || k.status === "error") && underListed(k.address)) out.add(k.address);
  }
  return out;
}

const FEW = 2;
const opened = new Set(); // agents whose line of helpers that need you is open

// Folding an agent leaves its helpers that need you in view: a few as rows, more as one line that
// opens on a click.
function needing(t, parent, kids, draw) {
  const waiting = kids.filter((k) => k.status === "blocked");
  const rows = () => waiting.map((k, i) => draw({ ...k, lines: [i === waiting.length - 1 ? "└" : "├"] }));
  if (waiting.length <= FEW) return rows();
  const open = opened.has(parent), color = t.blocked + "a6";
  return [h_flex().id(`needing-${parent}`).h(18).pl(28).pr(8).gap(6).rounded(5).flex_none().items_center().cursor_pointer().hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => { if (!opened.delete(parent)) opened.add(parent); cx.notify(); })
    .child(div().self_start().mt(-4).w(9).h(13).flex_none().border_l(1.5).border_b(1.5).rounded_bl(6).border_color(t.input))
    .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(10).flex_none().text_color(color))
    .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(color).child(`${waiting.length} helpers need you`)),
  ...(open ? rows() : [])];
}

// Herdr's grouping by status, which names each agent's space, plus "Recently idle"; the sort
// applies within a group. Herdr's `since` is when the status began; the list's own record starts
// when this copy first saw the agent.
export function statusList(list, t, v) {
  const order = new Map(agents().map((a, i) => [a.address, i]));
  const arrange = (top, changed, labels) => {
    const since = (a) => a.since ?? changed[a.address]?.at ?? 0;
    markRecent(top, Date.now(), since);
    let names = null;
    const sorted = arrangeAgents(top, v, {
      group: (i) => -(GROUP_RANK[i.state] ?? 0),
      index: (a) => order.get(a.address) ?? 0,
      changed: since,
      name: (a) => { names ??= labels(); const l = names.get(a.address); return l?.detail ?? l?.label ?? ""; },
    });
    top.splice(0, top.length, ...sorted);
  };
  return list.rows(t, false, { folded: v.helpers === "fold", needing, arrange });
}

export const dimIdle = (status, selected) => (status === "idle" && !selected ? 0.4 : 1);

export function machineIcon(t, address) {
  const machine = machineOf(address);
  return machine ? [div().id(`remote-${address}`).flex_none().tooltip(machine)
    .child(svg("mods/workspace-chrome/server.svg").size(12).text_color(t.dim))] : [];
}

export const spaceMenu = (id) => openOverlay({ mod: MOD, kind: "popup", width: 216, height: 260, props: { menu: "space", space: id } });

export function agentsTitle(t) {
  const needs = blocked().size;
  return h_flex().gap(6).items_center().child("Agents")
    .when(needs > 0, (el) => el.child(div().text_color(t.blocked).child(`${needs} ${needs === 1 ? "needs" : "need"} you`)));
}

// Whether any agent's helpers are in view, by its own choice or the list's default.
export function anyOpen() {
  const fold = view().helpers === "fold";
  const picked = choices();
  const parents = new Set(allTerminals().filter((k) => k.parent && k.state === "live").map((k) => k.parent));
  return agents().some((a) => parents.has(a.address) && !(picked[a.address] ?? fold));
}

export function foldAll(fold) {
  localStorage.setItem("helpers.folded", "{}");
  save({ helpers: fold ? "fold" : "show" });
}

export const foldIcon = (open) => svg(`mods/${MOD}/${open ? "fold-all" : "unfold-all"}.svg`).size(15).flex_none();

// The sort menu under the heading; its choices open in place.
export function sortBar(owner, t) {
  const v = view();
  const sort = SORTS.find((s) => s.id === v.sort);
  const item = (id, label, on, choose) => h_flex().id(`pick-${id}`).h(24).px(8).gap(8).items_center().rounded(5).text_size(12)
    .text_color(t.foreground).cursor_pointer().hover((x) => x.bg(t.hover))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => { choose(); owner.pick = false; cx.notify(); })
    .child(div().flex_1().min_w(0).truncate().child(label))
    .when(on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(13).flex_none()));
  const line = () => div().h(1).my(3).mx(8).bg(t.border);
  return v_flex().flex_none().mx(8).mb(4).gap(4)
    .child(h_flex().id("sort-agents").h(24).px(8).gap(5).items_center().rounded(6)
      .bg(owner.pick ? t.selected : t.raised).text_size(11.5).cursor_pointer().hover((x) => x.bg(t.hover))
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => { owner.pick = !owner.pick; cx.notify(); })
      .child(div().flex_none().text_color(t.dim).child("Sort"))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(`${sort.label} ${v.dir[v.sort] === "desc" ? "↓" : "↑"}`))
      .when(v.idle === "hide", (el) => el.child(div().flex_none().text_color(t.dim).child("idle hidden")))
      .child(svg("mods/workspace-chrome/chevron-down.svg").size(11).flex_none().text_color(t.dim)))
    .when(Boolean(owner.pick), (el) => el.child(v_flex().p(4).rounded(8).bg(t.background).border_1().border_color(t.border)
      .children(SORTS.map((s) => item(`sort-${s.id}`, s.label, v.sort === s.id, () => save({ sort: s.id }))))
      .child(line())
      .children(Object.entries(sort.dirs).map(([d, label]) => item(`dir-${d}`, label, v.dir[v.sort] === d, () => save({ dir: { ...v.dir, [v.sort]: d } }))))
      .child(line())
      .child(item("idle", "Show idle agents", v.idle === "show", () => save({ idle: v.idle === "show" ? "hide" : "show" })))));
}
