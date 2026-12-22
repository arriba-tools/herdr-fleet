import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { hc, exec, run, theme, props, closeOverlay, terminals, agents, checking, window, panes, shared, setShared } from "herdr";
import { fleet, counts, age, columns, resting, settings, SETTINGS, busyness, order } from "./model.js";
import { LAST, HISTORY, HISTORY_KEEP, SAMPLES, sample } from "./cpu.js";

const MACHINES_EVERY = 30000;
const CARD_W = 340;
const PANE_W = 400;
const METER_H = 24;
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

const stop = (_e, cx) => cx.stop_propagation();
const pct = (v) => (v == null ? "–" : `${Math.round(v)}%`);
const fade = (c) => String(c).slice(0, 7) + "8c";
const conf = () => settings(shared("fleet.settings"));

export default class Fleet extends View {
  init(_props, cx) {
    this.list = null;
    this.here = "this computer";
    this.open = new Set();
    this.width = 0;
    this.round = 0;
    this.tune = false;
    this.mode = props()?.overlay ? "window" : props()?.column ? "column" : "pane";
    this.docked = this.mode !== "window";
    this.handle = cx.focus_handle();
    if (!this.docked) this.handle.focus();
    if (checking()) return;
    cx.spawn(async (cx) => {
      try { this.here = (await exec("hostname", ["-s"])).stdout.trim() || this.here; } catch {}
      await this.machines();
      cx.notify();
      this.cpu(cx);
    });
    if (this.mode === "pane") cx.timer.after(250, () => this.settle());
    cx.timer.every(1000, (cx) => {
      if (window()?.visible !== false && Date.now() - this.round >= conf().every * 1000) this.cpu(cx);
    });
    cx.timer.every(MACHINES_EVERY, (cx) => cx.spawn(async (cx) => { await this.machines(); cx.notify(); }));
  }

  async machines() {
    let list = [];
    try { list = JSON.parse((await hc(["machine", "ls", "--json"])).stdout).machines ?? []; } catch {}
    this.list = [{ name: null, state: "connected" }, ...list.filter((m) => !m.temporary).map((m) => ({ name: m.name, state: m.state }))];
  }

  // One redraw per round: every redraw rebuilds the whole view. Copies in other tabs share samples.
  cpu(cx) {
    this.round = Date.now();
    const fresh = conf().every * 1000 - 2000;
    const up = (this.list ?? []).filter((m) => m.state === "connected");
    cx.spawn(async (cx) => {
      await Promise.all(up.map((m) => sample(m.name, fresh)));
      if (SAMPLES.count !== this.seen) { this.seen = SAMPLES.count; cx.notify(); }
    });
  }

  // The key splits in a new Fleet pane: a second one in a tab means close both, otherwise narrow it.
  settle() {
    const mine = panes().filter((p) => p.mod === "fleet");
    const twice = mine.filter((p) => mine.some((q) => q.tab === p.tab && q.pane !== p.pane));
    if (twice.length) { for (const p of twice) run("pane.close", { pane: p.pane }); return; }
    const known = new Set(shared("fleet.panes") ?? []);
    const fresh = mine.filter((p) => !known.has(p.pane));
    setShared("fleet.panes", mine.map((p) => p.pane));
    if (fresh.length !== 1) return;
    run("pane.rename", { pane: fresh[0].pane, name: "Fleet" });
    this.wide = fresh[0].pane;
    this.narrow();
  }

  // A new pane starts at half the tab; once its width is known, give the terminal the rest.
  narrow() {
    if (!this.wide || !this.width) return;
    const px = Math.round(this.width - PANE_W);
    if (px > 40) run("pane.resize", { pane: this.wide, direction: "right", px });
    this.wide = null;
  }

  go(r) {
    if (agents().some((a) => a.address === r.address)) run("agent.focus", { terminal: r.address });
    else run("terminal.peek", { terminal: r.address });
    if (!this.docked) closeOverlay(props().overlay);
  }

  render() {
    const t = theme();
    const c = conf();
    let cards = this.list ? fleet(this.list, terminals()) : [];
    if (c.offline === "hide") cards = cards.filter((m) => m.state === "connected");
    cards = order(cards, c.sort, c.dir[c.sort], (m) => busyness(HISTORY.get(m.name), LAST.get(m.name)), (m) => m.name ?? this.here);
    const all = counts(cards.flatMap((m) => m.agents));
    const n = this.width ? Math.max(1, Math.floor((this.width - 16) / (CARD_W + 12))) : 3;
    const cols = columns(cards, n, (m) => 4 + this.shown(m, c).length + m.programs.length);
    const body = !this.list
      ? div().p(16).text_color(t.dim).child("Reading the machines…")
      : h_flex().items_start().gap(12).p(this.docked ? 10 : 14).children(cols.map((col) => v_flex().flex_1().min_w(0).gap(12).children(col.map((m) => this.card(t, m, c)))));
    return v_flex().id("fleet").track_focus(this.handle).size_full().min_h(0).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .when(this.mode === "column", (el) => el.border_l(1).border_color(t.border))
      .on_size_change((size, cx) => { if (Math.abs(size.width - this.width) > 1) { this.width = size.width; this.narrow(); cx.notify(); } })
      .on_key_down((e) => { if (e.key === "escape" && !this.docked) closeOverlay(props().overlay); })
      .child(this.header(t, cards, all, c))
      .when(this.tune, (el) => el.child(this.panel(t, c)))
      .child(div().id("fleet-scroll").flex_1().min_h(0).overflow_y_scrollbar().child(body));
  }

  header(t, cards, n, c) {
    const parts = [`${cards.length} machines`];
    for (const k of ["working", "blocked", "error", "done"]) if (n[k]) parts.push(`${n[k]} ${k}`);
    return h_flex().h(this.docked ? 30 : 44).flex_none().px(this.docked ? 12 : 16).gap(10).items_center().border_b(1).border_color(t.border)
      .when(this.mode !== "pane", (el) => el.child(div().text_size(this.docked ? 12.5 : 14).font_semibold().child("Fleet")))
      .child(div().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(parts.join(" · ")))
      .child(div().flex_1())
      .when(this.width >= 600, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(`CPU every ${c.every} s`)))
      .child(this.button(t, "fleet-settings", "settings", "Settings", this.tune, (_e, cx) => { this.tune = !this.tune; cx.notify(); }))
      .when(!this.docked, (el) => el.child(this.button(t, "fleet-close", "x", "Close", false, () => closeOverlay(props().overlay))));
  }

  button(t, id, icon, label, on, action) {
    return h_flex().id(id).size(24).flex_none().items_center().justify_center().rounded(6).cursor_pointer().tooltip(label)
      .text_color(on ? t.foreground : t.dim).when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(svg(`mods/workspace-chrome/${icon}.svg`).size(14));
  }

  // Saved with setShared, so the column, panes and window all follow it.
  panel(t, c) {
    return v_flex().flex_none().gap(6).px(this.docked ? 12 : 16).py(10).border_b(1).border_color(t.border).bg(t.background)
      .children(SETTINGS.map((s) => {
        const now = s.key === "dir" ? c.dir[c.sort] : c[s.key];
        const pick = (v) => (s.key === "dir" ? { ...c, dir: { ...c.dir, [c.sort]: v } } : { ...c, [s.key]: v });
        return h_flex().gap(8).items_center()
          .child(div().w(92).flex_none().text_size(11.5).text_color(t.dim).child(s.label))
          .child(h_flex().gap(2).p(2).rounded(6).bg(t.raised).children(s.choices.map(([v, label]) =>
            div().id(`set-${s.key}-${v}`).px(7).h(20).flex().items_center().rounded(4).text_size(11.5).cursor_pointer()
              .text_color(now === v ? t.foreground : t.dim).when(now === v, (el) => el.bg(t.selected))
              .hover((x) => x.text_color(t.foreground)).on_mouse_down("left", stop)
              .on_click(() => setShared("fleet.settings", pick(v))).child(label))));
      }));
  }

  toggle(name) {
    if (this.open.has(name)) this.open.delete(name);
    else this.open.add(name);
  }

  // Resting agents fold into the footer until the card is opened, unless the settings show them.
  shown(m, c) {
    return c.resting === "show" || this.open.has(m.name) ? m.agents : m.agents.filter((a) => !resting(a));
  }

  card(t, m, c) {
    const key = m.name ?? "";
    const s = LAST.get(m.name);
    const up = m.state === "connected";
    const hot = (s?.busy ?? 0) >= 90;
    const rest = c.resting === "show" ? [] : m.agents.filter((a) => resting(a));
    const idle = rest.filter((a) => a.status === "idle").length;
    const foot = [];
    if (this.open.has(m.name) && rest.length) foot.push("hide resting");
    else {
      if (idle) foot.push(`${idle} idle`);
      if (rest.length > idle) foot.push(`${rest.length - idle} done earlier`);
    }
    if (m.shells) foot.push(`${m.shells} shell${m.shells === 1 ? "" : "s"}`);
    return v_flex().id(`card-${key}`).gap(6).p(10).rounded(8).border_1().border_color(t.border).bg(t.background)
      .child(h_flex().gap(8).items_center()
        .child(div().size(8).rounded(4).flex_none().bg(up ? t.ansi2 : t.blocked))
        .child(div().font_semibold().truncate().child(m.name ?? this.here))
        .when(!up, (el) => el.child(div().text_size(11).text_color(t.blocked).child(m.state.replace("_", " "))))
        .child(div().flex_1())
        .child(div().text_size(13).font_semibold().text_color(hot ? t.blocked : t.foreground).child(pct(s?.busy))))
      .child(h_flex().h(METER_H).gap(10).items_end()
        .child(this.cores(t, s))
        .child(div().flex_1())
        .child(this.history(t, m.name)))
      .child(div().text_size(11).text_color(s?.error ? t.blocked : t.dim).truncate().child(this.vitals(s, up, c)))
      .children(this.shown(m, c).map((a) => this.agentRow(t, a)))
      .children(m.programs.map((p) => this.programRow(t, p)))
      .when(foot.length > 0, (el) => el.child(div().id(`foot-${key}`).text_size(11).text_color(t.dim)
        .when(rest.length > 0, (d) => d.cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => { this.toggle(m.name); cx.notify(); }))
        .child(foot.join(" · "))));
  }

  vitals(s, up, c) {
    if (!s) return up ? "measuring…" : "not connected";
    if (s.error && !s.cores) return `CPU: ${s.error}`;
    const parts = [`mem ${pct(s.mem)}`, `${s.cpus} CPUs`];
    if (s.load != null) parts.push(`load ${s.load.toFixed(1)}`);
    const secs = Math.round((Date.now() - s.at) / 1000);
    if (secs > 2 * c.every) parts.push(secs < 60 ? `${secs} s ago` : `${age(s.at)} ago`);
    return parts.join(" · ");
  }

  cores(t, s) {
    return h_flex().h(METER_H).gap(1).items_end().children((s?.cores ?? []).map((c) =>
      div().w(5).h(Math.max(2, Math.round((c.busy / 100) * METER_H)))
        .bg(c.busy >= 90 ? t.blocked : c.efficiency ? fade(t.accent) : t.accent)));
  }

  history(t, name) {
    return h_flex().w(HISTORY_KEEP * 4).h(METER_H).gap(1).items_end().justify_end().bg(t.raised).children((HISTORY.get(name) ?? []).map((b) =>
      div().w(3).h(Math.max(1, Math.round(((b ?? 0) / 100) * METER_H))).bg((b ?? 0) >= 90 ? t.blocked : t.muted)));
  }

  mark(t, status) {
    const m = div().w(12).flex_none().text_center();
    if (status === "working") return m.text_color(t.working).frames(SPIN, 90);
    if (status === "blocked") return m.text_color(t.blocked).child("●");
    if (status === "error") return m.text_color(t.blocked).child("✕");
    if (status === "done") return m.text_color(t.done).child("✓");
    return m.text_color(t.idle).child("○");
  }

  agentRow(t, a) {
    const tag = [a.task, a.role].filter(Boolean).join(" · ");
    const tip = [a.address, a.folder, a.app, tag, a.msg].filter(Boolean).join(" · ");
    return h_flex().id(`a-${a.address}`).gap(6).px(4).h(20).items_center().rounded(4).cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip(tip).on_click(() => this.go(a))
      .child(this.mark(t, a.status))
      .child(div().flex_none().max_w(150).truncate().child(a.label))
      .when(Boolean(tag), (el) => el.child(div().flex_none().max_w(90).truncate().px(4).rounded(3).bg(t.raised)
        .text_size(10.5).text_color(t.muted).child(tag)))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(a.msg ?? ""))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(age(a.since)));
  }

  programRow(t, p) {
    return h_flex().id(`p-${p.address}`).gap(6).px(4).h(20).items_center().rounded(4).cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip(`${p.address} · ${p.folder}`).on_click(() => this.go(p))
      .child(div().w(12).flex_none().text_center().text_color(t.muted).child("›"))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(p.label))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(p.folder));
  }
}
