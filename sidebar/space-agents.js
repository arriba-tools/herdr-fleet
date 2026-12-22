import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, terminals, shared, setShared, layoutOptions, run } from "herdr";
import { LAYOUTS, SORTS, SPACE_SORTS, RANK, GROUP_RANK, viewOf, arrangeAgents, arrangeSpaces, withAgents, markRecent } from "./view.js";

export const MOD = "sheet-side-fleet";
const KEY = "spaces.view";

export const view = () => viewOf(shared(KEY), layoutOptions().helpers === "folded");
const save = (patch) => setShared(KEY, { ...(shared(KEY) ?? {}), ...patch });
const stop = (_e, cx) => cx.stop_propagation();

function choices() {
  try {
    const value = JSON.parse(localStorage.getItem("helpers.folded") ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

// A helper, or an agent started by another, shows under its topmost listed ancestor, which can be
// in another space than its own.
function family() {
  const listed = new Map(agents().map((a) => [a.address, a]));
  const all = terminals();
  const parentOf = new Map(all.map((k) => [k.address, k.parent]));
  const root = (address) => {
    let top = listed.get(address) ?? null;
    for (let p = parentOf.get(address), n = 0; p && n < 32; p = parentOf.get(p), n++) if (listed.has(p)) top = listed.get(p);
    return top;
  };
  return { listed, all, root };
}

// Rows marked "Needs you", by address, with the space each shows in.
function blocked() {
  const { listed, all, root } = family();
  const out = new Map();
  for (const a of listed.values()) if (a.status === "blocked") out.set(a.address, root(a.address)?.space);
  for (const k of all) {
    if (k.state !== "live" || !k.parent || listed.has(k.address) || (k.status !== "blocked" && k.status !== "error")) continue;
    const top = root(k.address);
    if (top) out.set(k.address, top.space);
  }
  return out;
}

// Space id -> what its rows hold: {need, recent, working, agents, marks}.
function spaceStats(list) {
  const { listed, root } = family();
  const out = new Map();
  const of = (space) => {
    if (!out.has(space)) out.set(space, { need: 0, recent: 0, working: 0, agents: 0, marks: [] });
    return out.get(space);
  };
  for (const a of listed.values()) {
    if (root(a.address) !== a) continue;
    const s = of(a.space);
    s.agents += 1;
    if (a.status === "working") s.working += 1;
    s.recent = Math.max(s.recent, a.since ?? list?.changed?.[a.address]?.at ?? 0);
    if (a.status !== "blocked") s.marks.push(a.status);
  }
  for (const space of blocked().values()) if (space != null) of(space).need += 1;
  for (const s of out.values()) s.marks.sort((x, y) => (RANK[y] ?? 0) - (RANK[x] ?? 0));
  return out;
}

// The rows to draw, their stats, and the machines that lost a row to hiding, so they don't
// offer "New space there".
export function spaceRows(all, v, list) {
  const stats = spaceStats(list);
  const busy = new Set([...stats].filter(([, s]) => s.agents > 0).map(([id]) => id));
  const rows = withAgents(arrangeSpaces(all, v, stats), v, busy);
  const shown = new Set(rows);
  return { rows, stats, hiddenOn: new Set(all.filter((r) => !shown.has(r)).map((r) => r.w.machine ?? null)) };
}

// Herdr's `since` is when the status began; the list's own record starts when this copy first saw it.
function arranger(v, group, recent = false) {
  const order = new Map(agents().map((a, i) => [a.address, i]));
  return (top, changed, labels) => {
    const since = (a) => a.since ?? changed[a.address]?.at ?? 0;
    if (recent) markRecent(top, Date.now(), since);
    let names = null;
    const sorted = arrangeAgents(top, v, {
      group,
      index: (a) => order.get(a.address) ?? 0,
      changed: since,
      name: (a) => { names ??= labels(); const l = names.get(a.address); return l?.detail ?? l?.label ?? ""; },
    });
    top.splice(0, top.length, ...sorted);
  };
}

// Folding an agent leaves its helpers that need you in view.
const needing = (kids) => kids.filter((k) => k.status === "blocked").map((k, i, all) => ({ ...k, lines: [i === all.length - 1 ? "└" : "├"] }));

// Herdr's agent rows by space, keyed `space-<id>`, in the list's order, which agent.next and
// agent.select follow.
export function agentsBySpace(list, t, rows, v) {
  const at = new Map(rows.map((r, i) => [r.w.id, i]));
  const out = new Map();
  list.rows(t, false, { out, folded: v.helpers === "fold", needing, arrange: arranger(v, (i) => at.get(i.agent.space) ?? rows.length) });
  return out;
}

// Herdr's own grouping by status, which names each agent's space, plus "Recently idle"; the sort
// applies within a group.
export function statusList(list, t, v) {
  return list.rows(t, false, { folded: v.helpers === "fold", needing, arrange: arranger(v, (i) => -(GROUP_RANK[i.state] ?? 0), true) });
}

export function bodyFor(v, w, under) {
  if (!under || (v.layout === "compact" && !w.active)) return null;
  return under.get(`space-${w.id}`);
}

// One child per space, so the list's scroll-to-active index still counts spaces.
export function nest(row, body) {
  if (!body?.length) return row;
  return v_flex().flex_none().child(row).child(v_flex().flex_none().pl(14).children(body));
}

function token(t, status) {
  const slot = h_flex().w(10).flex_none().items_center().justify_center();
  if (status === "working") return slot.child(svg("mods/workspace-chrome/spinner.svg").size(10).text_color(t.working));
  const dot = div().size(7).rounded_full();
  return slot.child(status === "done" ? dot.bg(t.done) : dot.border(1.5).border_color(t.idle ?? t.dim));
}

function marks(t, s, v, max) {
  const shown = v.idle === "hide" ? s.marks.filter((m) => m !== "idle") : s.marks;
  return [
    ...(s.need ? [h_flex().h(16).px(5).flex_none().items_center().justify_center().rounded(5)
      .bg(t.blocked + "26").text_color(t.blocked).text_size(10.5).font_semibold().child(String(s.need))] : []),
    ...shown.slice(0, max).map((m) => token(t, m)),
    ...(shown.length > max ? [div().flex_none().text_size(10.5).text_color(t.dim).child(`+${shown.length - max}`)] : []),
  ];
}

// Compact: a space's agents as marks on its own row, in place of its git details.
export function spaceTail(owner, w, t) {
  if (owner.view?.layout !== "compact") return null;
  const s = owner.stats?.get(w.id);
  if (!s || (!s.need && !s.marks.length)) return null;
  return h_flex().flex_1().min_w(0).justify_end().gap(4).items_center().children(marks(t, s, owner.view, 4));
}

// Tiles: two columns of spaces, then the active space's agents.
export function tiles(owner, t, rows, fill, under) {
  const v = owner.view;
  const tile = ({ w }) => {
    const s = owner.stats?.get(w.id);
    return v_flex().id(`tile-${w.id}`).h(44).px(8).py(6).justify_between().rounded(8).border_1()
      .border_color(w.active ? t.input : t.border).bg(w.active ? t.selected : t.raised).cursor_pointer()
      .when(!w.active, (el) => el.hover((x) => x.bg(t.hover)))
      .tooltip([w.name, w.machine].filter(Boolean).join(" · "))
      .on_click(() => run("space.select", { id: w.id }))
      .on_mouse_down("right", () => owner.menu(w))
      .child(h_flex().gap(6).items_center().min_w(0)
        .child(div().size(8).rounded(2).flex_none().bg(fill(w)))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(w.active ? t.foreground : t.muted).child(w.name)))
      .child(h_flex().h(16).gap(4).items_center().children(s ? marks(t, s, v, 6) : []));
  };
  const cols = [[], []];
  rows.forEach((r, i) => cols[i % 2].push(tile(r)));
  const grid = h_flex().flex_none().gap(6).items_start().children(cols.map((c) => v_flex().flex_1().min_w(0).gap(6).children(c)));
  const active = rows.find((r) => r.w.active)?.w;
  if (!active) return [grid];
  const head = h_flex().flex_none().h(28).mt(10).px(8).gap(7).items_center().border_t(1).border_color(t.border).text_size(11.5).text_color(t.dim)
    .child(div().min_w(0).truncate().font_medium().text_color(t.foreground).child(active.name))
    .when(Boolean(active.machine), (el) => el.child(div().flex_none().child(active.machine)));
  return [grid, head, ...(under?.get(`space-${active.id}`) ?? [])];
}

export function spacesTitle(t) {
  const needs = blocked().size;
  return h_flex().gap(6).items_center().child(view().layout === "status" ? "Agents" : "Spaces")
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

// Two menus under the heading; the open one lists its choices in place.
export function sortBar(owner, t) {
  const v = view();
  const status = v.layout === "status";
  const sort = SORTS.find((s) => s.id === v.sort);
  const button = (key, label, value) => h_flex().id(`sort-${key}`).flex_1().min_w(0).h(24).px(8).gap(5).items_center().rounded(6)
    .bg(owner.pick === key ? t.selected : t.raised).text_size(11.5).cursor_pointer().hover((x) => x.bg(t.hover))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => { owner.pick = owner.pick === key ? null : key; cx.notify(); })
    .child(div().flex_none().text_color(t.dim).child(label))
    .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(value))
    .child(svg("mods/workspace-chrome/chevron-down.svg").size(11).flex_none().text_color(t.dim));
  const item = (id, label, on, choose) => h_flex().id(`pick-${id}`).h(24).px(8).gap(8).items_center().rounded(5).text_size(12)
    .text_color(t.foreground).cursor_pointer().hover((x) => x.bg(t.hover))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => { choose(); owner.pick = null; cx.notify(); })
    .child(div().flex_1().min_w(0).truncate().child(label))
    .when(on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(13).flex_none()));
  const list = owner.pick === "spaces" && !status
    ? SPACE_SORTS.map(([id, label]) => item(`spaces-${id}`, label, v.spaces === id, () => save({ spaces: id })))
    : owner.pick === "agents" ? [
      ...SORTS.map((s) => item(`sort-${s.id}`, s.label, v.sort === s.id, () => save({ sort: s.id }))),
      div().h(1).my(3).mx(8).bg(t.border),
      ...Object.entries(sort.dirs).map(([d, label]) => item(`dir-${d}`, label, v.dir[v.sort] === d, () => save({ dir: { ...v.dir, [v.sort]: d } }))),
    ] : null;
  return v_flex().flex_none().mx(8).mb(4).gap(4)
    .child(h_flex().gap(4)
      .when(!status, (el) => el.child(button("spaces", "Spaces", SPACE_SORTS.find(([id]) => id === v.spaces)[1])))
      .child(button("agents", "Agents", `${sort.label} ${v.dir[v.sort] === "desc" ? "↓" : "↑"}`)))
    .when(Boolean(list), (el) => el.child(v_flex().p(4).rounded(8).bg(t.background).border_1().border_color(t.border).children(list ?? [])));
}

// Under the heading, like Fleet's settings: each choice a segmented row under its label.
export function viewPanel(t) {
  const v = view();
  const rows = [
    ["Layout", v.layout, LAYOUTS, (id) => save({ layout: id })],
    ["Idle agents", v.idle, [["show", "Show"], ["hide", "Hide"]], (id) => save({ idle: id })],
    ["Spaces without agents", v.empty, [["show", "Show"], ["hide", "Hide"]], (id) => save({ empty: id })],
  ];
  return v_flex().flex_none().mx(8).mb(6).p(8).gap(8).rounded(8).bg(t.background).border_1().border_color(t.border)
    .children(rows.map(([label, now, options, pick]) => v_flex().gap(4)
      .child(div().text_size(11).text_color(t.dim).child(label))
      .child(h_flex().gap(2).p(2).rounded(6).bg(t.raised).children(options.map(([id, name]) =>
        div().id(`view-${label}-${id}`).flex_1().min_w(0).h(22).flex().items_center().justify_center().rounded(4)
          .text_size(11.5).truncate().cursor_pointer()
          .text_color(now === id ? t.foreground : t.dim).when(now === id, (el) => el.bg(t.selected))
          .hover((x) => x.text_color(t.foreground))
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => { pick(id); cx.notify(); }).child(name))))));
}
