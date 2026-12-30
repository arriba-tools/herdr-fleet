import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, exec, openOverlay, props, setShared, settings, shared } from "herdr";
import { GITHUB, markAllRead } from "./github.js";
import { JIRA, markJiraRead } from "./jira.js";
import { age, groupNotifications } from "./model.js";

const ROW_H = 28;
const HEAD_H = 38;
const LIST_H = 460;
const LIST_W = 720;
const ICONS = { PullRequest: "pull-request", Issue: "issue", Release: "release", CheckSuite: "checks", Discussion: "discussion", Jira: "jira" };

const open = (url) => exec("open", [url]).catch(() => {});
const folded = () => shared("fleet.githubFolded") ?? ["releases"];
const unread = () => [...(GITHUB.list ?? []), ...(JIRA.list ?? [])].sort((a, b) => b.at - a.at);
const site = (n) => (n.type === "Jira" ? n.repo : n.repo.split("/").pop());
const about = (n) => [`${n.repo} · ${n.title}`, n.detail].filter(Boolean).join("\n");
const color = (t, group) => (group === "needs" ? t.blocked : t.dim);
const glyph = (n) => svg(`mods/fleet/${ICONS[n.type] ?? "bell"}.svg`).size(13).flex_none();
const read = (cx, items) => {
  const jira = items.filter((n) => n.type === "Jira");
  if (jira.length) markJiraRead(jira);
  cx.spawn(async (cx) => { await markAllRead(items.filter((n) => n.type !== "Jira").map((n) => n.id)); cx.notify(); });
  cx.notify();
};

const refused = () => GITHUB.refused && (GITHUB.refused.startsWith("gh auth")
  ? { text: "can't mark read: gh needs the notifications scope", tip: `Run: ${GITHUB.refused}` }
  : { text: "can't mark read", tip: `GitHub refused: ${GITHUB.refused}` });

const refusal = (t) => (refused() ? [div().id("gh-refused").flex_none().text_size(11).text_color(t.blocked).tooltip(refused().tip).child(refused().text)] : []);

// Opens above the bar, whose box its last press gave. The overlay is as tall as the list can get,
// with the list at its foot, so the list stays by the bar as it grows and shrinks.
function openList(box) {
  const zoom = settings().zoom || 1;
  openOverlay({ mod: "fleet", kind: "popup", frame: "none", height: LIST_H, props: { notices: true },
    width: box ? Math.min(LIST_W, box.width / zoom - 16) : LIST_W, at: box ? { x: box.x + 8, y: box.y - (LIST_H + 6) * zoom } : "pointer" });
}

// The bar: how many unread notifications each group has, and the newest that matters most.
export function noticeBar(view, t) {
  const groups = groupNotifications(unread());
  const top = groups[0]?.items[0];
  const status = !GITHUB.list ? (GITHUB.error ? `gh: ${GITHUB.error}` : "Reading GitHub…") : "No unread notifications";
  return h_flex().id("github").size_full().pl(10).pr(8).gap(8).items_center().bg(t.background).border_t(1).border_color(t.border)
    .text_size(12).text_color(t.foreground)
    .on_mouse_down("left", (e) => { view.box = e.bounds ?? null; })
    .child(h_flex().id("gh-site").size(24).flex_none().items_center().justify_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(GITHUB.error ? `gh: ${GITHUB.error}` : "Open GitHub notifications").on_click(() => open("https://github.com/notifications"))
      .child(svg("icons/gh.svg").size(14).flex_none().text_color(t.foreground)))
    .children(refusal(t))
    .when(!top, (el) => el.child(div().min_w(0).truncate().text_color(t.dim).child(status)))
    .when(Boolean(top), (el) => el.child(h_flex().id("gh-list").flex_1().min_w(0).h(24).px(6).gap(10).items_center().rounded(6)
      .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("List them").on_click(() => openList(view.box))
      .children(groups.map((g) => div().flex_none().text_color(color(t, g.id)).child(g.brief)))
      .child(div().w(1).h(14).flex_none().bg(t.border))
      .child(glyph(top).text_color(color(t, groups[0].id)))
      .child(div().flex_none().text_color(t.dim).child(site(top)))
      .child(div().flex_1().min_w(0).truncate().child(top.title))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(`${top.reason} · ${age(top.at, Date.now())}`))));
}

function notice(view, t, n, group, now) {
  const hot = view.hot === n.id;
  return h_flex().id(`gh-${n.id}`).h(ROW_H).flex_none().pl(24).pr(8).gap(8).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
    .tooltip(about(n))
    .on_hover((over, cx) => { if (over) view.hot = n.id; else if (hot) view.hot = null; cx.notify(); })
    .on_click((_e, cx) => { open(n.link); read(cx, [n]); })
    .child(glyph(n).text_color(color(t, group)))
    .child(div().w(110).flex_none().truncate().text_color(t.muted).child(site(n)))
    .child(h_flex().flex_1().min_w(0).gap(5)
      .child(div().min_w(0).when(Boolean(n.detail), (el) => el.max_w(250)).truncate().child(n.title))
      .when(Boolean(n.detail), (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${n.detail}`))))
    .when(group !== "releases", (el) => el.child(div().flex_none().max_w(150).truncate().text_size(11).text_color(t.dim).child(n.reason)))
    .child(h_flex().w(28).flex_none().justify_end().text_size(11).text_color(t.dim)
      .child(hot ? h_flex().id(`gh-read-${n.id}`).size(20).items_center().justify_center().rounded(5).hover((s) => s.bg(t.selected).text_color(t.foreground))
        .tooltip("Mark read without opening").on_click((_e, cx) => { cx.stop_propagation(); read(cx, [n]); })
        .child(svg("mods/fleet/dismiss.svg").size(12)) : age(n.at, now)));
}

// The list the bar opens. Opening a notification or dismissing it marks it read.
export function noticeList(view, t) {
  const now = Date.now();
  const shut = folded();
  const groups = groupNotifications(unread());
  const link = (id, label, tip, act) => div().id(id).flex_none().px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(label);
  const heading = (g) => h_flex().id(`gh-group-${g.id}`).h(ROW_H).flex_none().px(8).gap(6).items_center().rounded(6).text_size(11.5).cursor_pointer()
    .on_click((_e, cx) => { setShared("fleet.githubFolded", shut.includes(g.id) ? shut.filter((id) => id !== g.id) : [...shut, g.id]); cx.notify(); })
    .child(svg(`mods/workspace-chrome/chevron-${shut.includes(g.id) ? "right" : "down"}.svg`).size(11).flex_none().text_color(t.dim))
    .child(div().font_medium().text_color(g.id === "needs" ? t.blocked : t.muted).child(g.label))
    .child(div().text_color(t.dim).child(String(g.items.length)))
    .child(div().flex_1())
    .child(link(`gh-clear-${g.id}`, "mark all read", `Mark these ${g.items.length} read`, (cx) => read(cx, g.items)));
  const rows = groups.reduce((n, g) => n + 1 + (shut.includes(g.id) ? 0 : g.items.length), 0) || 1;
  const close = () => closeOverlay(props().overlay);
  const list = v_flex().id("notices").w_full().h(Math.min(HEAD_H + 12 + rows * ROW_H, LIST_H)).flex_none().overflow_hidden()
    .rounded(10).border_1().border_color(t.border).shadow_lg().bg(t.popover).text_color(t.foreground).text_size(12.5)
    .child(h_flex().h(HEAD_H).flex_none().pl(14).pr(8).gap(8).items_center().border_b(1).border_color(t.border)
      .child(div().font_semibold().child("Notifications"))
      .child(div().text_size(11.5).text_color(t.dim).child(`${unread().length}${GITHUB.list?.length >= 50 ? "+" : ""} unread`)) // gh reads 50 at most
      .children(refusal(t))
      .when(Boolean(JIRA.error), (el) => el.child(div().id("jira-error").min_w(0).truncate().text_size(11).text_color(t.blocked).tooltip(JIRA.error).child(`Jira: ${JIRA.error}`)))
      .child(div().flex_1())
      .when(Boolean(JIRA.site), (el) => el.child(link("jira-open", "open Jira", "Open your work in Jira", () => { open(`https://${JIRA.site}/jira/your-work`); close(); })))
      .child(link("gh-open", "open GitHub", "Open GitHub notifications", () => { open("https://github.com/notifications"); close(); })))
    .child(div().id("notices-scroll").flex_1().min_h(0).overflow_y_scrollbar().child(v_flex().p(5)
      .when(!groups.length, (el) => el.child(h_flex().h(ROW_H).px(8).items_center().text_color(t.dim).child("No unread notifications")))
      .children(groups.flatMap((g) => [heading(g), ...(shut.includes(g.id) ? [] : g.items.map((n) => notice(view, t, n, g.id, now)))]))));
  return v_flex().w_full().h(LIST_H).child(div().id("notices-beside").flex_1().on_mouse_down("left", close)).child(list);
}
