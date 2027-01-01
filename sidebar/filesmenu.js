import { div, image, svg } from "gpui-kit";
import { ScrollHandle, Scrollbar, h_flex, v_flex } from "gpui-base";
import { terminals } from "herdr";
import { PREVIEWS, makePreviews, openFolder, openLink, preview, reveal, showOutput, toClipboard } from "./actions.js";
import { WIDTH, close, closeStray, listsOf, onList } from "./files.js";
import { later } from "./later.js";
import { MOD } from "./status.js";
import { threadAt } from "./threads.js";
import { ACROSS, IN_VIEW, THREAD_STATES, ago, fit, isThread, machineOf } from "./view.js";

const PAD = 10, GAP = 8, ROW_H = 27, LINKS = 5;
const BAR_W = 12, TILE_W = Math.floor((WIDTH - 2 - PAD - BAR_W - (ACROSS - 1) * GAP) / ACROSS), TILE_H = 142, PICTURE_H = 92;
const JIRA_BLUE = "#2684FF";
const chrome = (name) => `mods/workspace-chrome/${name}.svg`;
const own = (name) => `mods/${MOD}/${name}.svg`;
const kindOf = (name) => name.slice(name.lastIndexOf(".") + 1).toUpperCase();

// What an agent wrote, beside the sidebar.
export class FilesMenu {
  constructor({ agent, top, overlay }, cx) {
    this.agent = agent;
    this.top = top;
    this.machine = machineOf(agent.address);
    this.scroll = ScrollHandle.new();
    this.topRow = 0;
    this.program = terminals().find((k) => k.address === agent.address)?.program;
    cx.timer.every(100, (cx) => {
      closeStray(overlay);
      this.load();
      if (this.turn !== PREVIEWS.turn || this.drawn !== this.copied) { this.turn = PREVIEWS.turn; this.drawn = this.copied; cx.notify(); }
    });
  }

  load() {
    const row = Math.floor(this.scroll.offset().y / (TILE_H + GAP));
    if (row === this.topRow) return;
    this.topRow = row;
    const items = listsOf(this.agent.address)?.output.items.slice(row * ACROSS, row * ACROSS + IN_VIEW + ACROSS) ?? [];
    later(() => makePreviews(this.machine, items));
  }

  copy(id, item) {
    this.copied = { id, icon: "spinner" };
    later(async (cx) => {
      const done = this.copied = (await toClipboard(this.machine, item)) ? { id, icon: "check" } : null;
      await cx.sleep(1500);
      if (this.copied === done) this.copied = null;
    });
  }

  leave(act) {
    close();
    later(act);
  }

  button(t, id, icon, tip, act) {
    return h_flex().id(id).size(20).items_center().justify_center().rounded(5).text_color(t.muted).hover((s) => s.bg(t.selected).text_color(t.foreground)).tooltip(tip)
      .on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(svg(icon).size(12));
  }

  buttons(t, id, item) {
    const done = this.copied?.id === id ? this.copied.icon : null;
    return [
      this.button(t, `${id}-copy`, done ? chrome(done) : own("copy"), done === "check" ? "Copied" : item.url ? "Copy the link" : "Copy the file", () => { if (!done) this.copy(id, item); }),
      ...(this.machine || item.url ? [] : [this.button(t, `${id}-reveal`, chrome("folder"), "Show in Finder", () => this.leave(() => reveal(item)))]),
    ];
  }

  hover(id) {
    return (over, cx) => { if (over) this.hot = id; else if (this.hot === id) this.hot = null; cx.notify(); };
  }

  active(id) { return this.hot === id || this.copied?.id === id; }

  tile(t, item, i) {
    const id = `output-${i}`, shot = preview(this.machine, item);
    const size = shot && fit(shot, TILE_W - 2);
    return v_flex().id(id).relative().w(TILE_W).h(TILE_H).flex_none().overflow_hidden().rounded(8).border_1().border_color(this.active(id) ? t.accent : t.border).bg(t.raised).cursor_pointer()
      .tooltip(item.path)
      .on_hover(this.hover(id))
      .on_click(() => this.leave(() => showOutput(this.machine, item)))
      .child(h_flex().w_full().h(PICTURE_H).flex_none().overflow_hidden().rounded_t(7).justify_center().bg(shot?.clear ? "#ffffff" : t.background)
        .when(!shot, (el) => el.items_center().child(div().px(7).py(2).rounded(5).bg(t.selected).text_size(11).font_semibold().text_color(t.muted).child(kindOf(item.name))))
        .when(Boolean(shot), (el) => el.when(size.h <= PICTURE_H, (el) => el.items_center()).when(size.h > PICTURE_H, (el) => el.items_start())
          .child(image(shot.image).w(size.w).h(size.h).rounded(7).flex_none())))
      .child(v_flex().w_full().px(8).py(5).border_t(1).border_color(t.border)
        .child(div().w_full().truncate().text_size(12).font_medium().child(item.name))
        .child(h_flex().w_full().gap(4).text_size(11).text_color(t.dim)
          .child(div().flex_1().min_w(0).truncate().child(item.where === "." ? "its own folder" : item.where))
          .child(div().flex_none().child(ago(Date.now() - item.at)))))
      .when(this.active(id), (el) => el.child(h_flex().absolute().top(5).right(5).gap(1).p(1).rounded(6).bg(t.popover).border_1().border_color(t.border).children(this.buttons(t, id, item))));
  }

  outputs(t, items) {
    const scrolls = items.length > IN_VIEW;
    return div().relative().w_full()
      .child(h_flex().id("wrote-output").w_full().flex_wrap().items_start().gap(GAP).pl(PAD).when(scrolls, (el) => el.max_h(2.5 * TILE_H + 2 * GAP).overflow_y_scroll().track_scroll(this.scroll))
        .children(items.map((item, i) => this.tile(t, item, i))))
      .when(scrolls, (el) => el.child(Scrollbar.vertical("wrote-output").mode("always").absolute().inset_0()));
  }

  row(t, id, { icon, tint, name, where, at }, tip, act, item) {
    return h_flex().id(id).h(ROW_H).px(8).gap(9).rounded(6).flex_none().items_center().cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(tip).on_hover(this.hover(id)).on_click(act)
      .child(svg(icon).size(13).flex_none().text_color(tint))
      .child(div().flex_none().max_w(230).truncate().child(name))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(where))
      .child(h_flex().min_w(26).flex_none().justify_end().text_size(11).text_color(t.dim)
        .children(item && this.active(id) ? this.buttons(t, id, item) : [ago(Date.now() - at)]));
  }

  link(t, item, i) {
    const { title, state, draft } = threadAt(item.page) ?? {};
    const about = state && `${draft ? "draft, " : ""}${THREAD_STATES[state].text}`;
    const tint = item.icon === "jira" ? JIRA_BLUE : state ? t[THREAD_STATES[state].color] : isThread(item.page) ? t.muted : t.accent;
    return this.row(t, `link-${i}`, { ...item, icon: own(item.icon), tint, where: title ?? item.where }, [about, item.url].filter(Boolean).join("\n"), () => this.leave(() => openLink(item.url)), item);
  }

  // The half row says that there are more.
  links(t, items) {
    const scrolls = items.length > LINKS;
    return div().relative().w_full()
      .child(v_flex().id("wrote-links").w_full().when(scrolls, (el) => el.max_h((LINKS + 0.5) * ROW_H).pr(12).overflow_y_scroll())
        .children(items.map((item, i) => this.link(t, item, i))))
      .when(scrolls, (el) => el.child(Scrollbar.vertical("wrote-links").mode("always").absolute().inset_0()));
  }

  folder(t, item, i) {
    return h_flex().id(`folder-${i}`).h(24).max_w(220).px(8).gap(6).flex_none().items_center().rounded(6).bg(t.raised).border_1().border_color(t.border).cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(item.path).on_click(() => this.leave(() => openFolder(this.machine, item.path, this.agent.space)))
      .child(svg(chrome("folder")).size(12).flex_none().text_color(t.working))
      .child(div().min_w(0).truncate().text_size(12).child(item.name));
  }

  heading(t, label, { items, more }) {
    return h_flex().h(ROW_H).px(8).gap(6).flex_none().items_center().text_size(11.5)
      .child(div().font_semibold().text_color(t.muted).child(label))
      .child(div().text_color(t.dim).child(more ? `${items.length} of ${items.length + more}` : String(items.length)));
  }

  render(t) {
    const lists = listsOf(this.agent.address);
    if (!lists) return div();
    const { root, output, links, folders } = lists;
    const section = (el) => el.flex_none().pt(4).pb(6).px(PAD - 8);
    const parts = [
      ...(output.items.length ? [v_flex().flex_none().pt(4).pb(PAD).child(this.heading(t, "Output", output).px(PAD)).child(this.outputs(t, output.items))] : []),
      ...(links.items.length ? [section(v_flex()).child(this.heading(t, "Links", links)).child(this.links(t, links.items))] : []),
      ...(folders.items.length ? [v_flex().flex_none().px(PAD).pt(4).pb(PAD).child(this.heading(t, "Folders", folders).px(0))
        .child(h_flex().w_full().flex_wrap().gap(6).children(folders.items.map((item, i) => this.folder(t, item, i))))] : []),
    ];
    const pic = this.program?.icon;
    const list = v_flex().id("wrote").w_full().min_h(0).flex_shrink(1).overflow_hidden().rounded(12).border_1().border_color(t.border).shadow_lg()
      .bg(t.popover).text_color(t.foreground).text_size(12.5)
      .on_hover((over, cx) => onList(cx, over))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(h_flex().h(42).flex_none().pl(PAD + 2).pr(PAD).gap(8).items_center().border_b(1).border_color(t.border)
        .when(Boolean(pic), (el) => el.child((this.program.tint ? svg(pic).text_color(t.foreground) : image(pic)).size(15).flex_none()))
        .child(div().min_w(0).truncate().text_size(13).font_semibold().child(this.agent.name))
        .when(Boolean(this.machine), (el) => el.child(h_flex().flex_none().gap(5).px(7).py(2).rounded(5).bg(t.selected).text_size(11).text_color(t.muted)
          .child(svg(chrome("server")).size(11).flex_none()).child(this.machine)))
        .child(div().flex_1())
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child("last 7 days"))
        .child(h_flex().id("open-root").flex_none().h(24).px(8).gap(6).items_center().rounded(6).bg(t.selected).text_size(11.5).cursor_pointer().hover((s) => s.bg(t.hover))
          .tooltip(root).on_click(() => this.leave(() => openFolder(this.machine, root, this.agent.space)))
          .child(svg(chrome("folder")).size(12).flex_none().text_color(t.working)).child("Open folder")))
      .child(v_flex().id("wrote-scroll").min_h(0).flex_shrink(1).overflow_y_scroll()
        .children(parts.map((part, i) => (i ? part.border_t(1).border_color(t.border) : part))));
    // The space above gives way first when the list would run off the bottom.
    return v_flex().size_full().pb(8).child(div().id("wrote-above").h(this.top).flex_shrink(1000).min_h(8).on_mouse_down("left", close))
      .child(list).child(div().id("wrote-below").flex_1().min_h(0).on_mouse_down("left", close));
  }
}
