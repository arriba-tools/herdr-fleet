import { div, svg } from "gpui-kit";
import { Scrollbar, h_flex, v_flex } from "gpui-base";
import { closeOverlay, exec, openOverlay, props, setShared, settings, shared } from "herdr";
import { GITHUB, markAllRead } from "./github.js";
import { JIRA, jiraList, markJiraRead, setView, view as jiraView } from "./jira.js";
import { JIRA_ROLES, JIRA_SPANS, age, groupNotifications } from "./model.js";

const ROW_H = 28;
const HEAD_H = 38;
const FILTER_H = 32;
const LIST_H = 460;
const LIST_SHARE = 0.75; // of the bar's width
const REST_MS = 200;
const ICONS = { PullRequest: "pull-request", Issue: "issue", Release: "release", CheckSuite: "checks", Discussion: "discussion", Jira: "jira" };

// Each has a button in the bar and a list of its own.
const SITES = {
  github: { name: "GitHub", logo: "icons/gh.svg", at: GITHUB, list: () => GITHUB.list, url: () => "https://github.com/notifications", read: (items) => markAllRead(items.map((n) => n.id)) },
  jira: { name: "Jira", logo: "mods/fleet/jira.svg", at: JIRA, list: jiraList, url: () => `https://${JIRA.site}/jira/your-work`, read: markJiraRead },
};

const open = (url) => exec("open", [url]).catch(() => {});
const folded = () => shared("fleet.githubFolded") ?? ["releases"];
const place = (n) => (n.type === "Jira" ? n.repo : n.repo.split("/").pop());
const color = (t, group) => (group === "needs" ? t.blocked : t.dim);
const glyph = (n) => svg(`mods/fleet/${ICONS[n.type] ?? "bell"}.svg`).size(13).flex_none();
const read = (cx, site, items) => { cx.spawn(async (cx) => { await site.read(items); cx.notify(); }); cx.notify(); };

function problem(t, site) {
  const { refused, error } = site.at;
  const [text, tip] = refused ? (refused.startsWith("gh auth") ? ["can't mark read: gh needs the notifications scope", `Run: ${refused}`] : ["can't mark read", `GitHub refused: ${refused}`])
    : error ? [error, error] : [];
  return text ? [div().id(`problem-${site.name}`).min_w(0).truncate().text_size(11).text_color(t.blocked).tooltip(tip).child(text)] : [];
}

// Opens above the bar, over the button. The overlay is as tall as the list can get, with the list at
// its foot, so the list stays by the bar as it grows and shrinks.
function openList(id, bar, button) {
  const zoom = settings().zoom || 1;
  const across = bar ? bar.width / zoom : 960;
  const width = Math.max(Math.min(560, across - 16), across * LIST_SHARE);
  const at = bar && button ? { x: Math.max(bar.x + 8 * zoom, Math.min(button.x, bar.x + bar.width - (width + 8) * zoom)), y: bar.y - (LIST_H + 6) * zoom } : "pointer";
  openOverlay({ mod: "fleet", kind: "popup", frame: "none", width, height: LIST_H, at, props: { notices: id } });
}

// One site: how many unread notifications each group has, and the newest that matters most.
function siteButton(view, t, id) {
  const site = SITES[id];
  const list = site.list();
  const groups = groupNotifications(list ?? []);
  const top = groups[0]?.items[0];
  const lists = Boolean(top) || (id === "jira" && Boolean(list)); // Jira's list also holds its filters
  return h_flex().id(`bar-${id}`).min_w(0).h(24).px(6).gap(10).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
    .when(Boolean(top), (el) => el.flex_1())
    .tooltip(lists ? `List what's new in ${site.name}` : `Open ${site.name}`)
    .on_mouse_down("left", (e) => { view.button = e.bounds ?? null; })
    .on_click(() => (lists ? openList(id, view.bar, view.button) : open(site.url())))
    .child(svg(site.logo).size(14).flex_none().text_color(top ? t.foreground : t.dim))
    .children(problem(t, site))
    .when(!top && !site.at.error, (el) => el.child(div().flex_none().text_color(t.dim).child(list ? "nothing new" : "reading…")))
    .when(Boolean(top), (el) => el
      .children(groups.map((g) => div().flex_none().text_color(color(t, g.id)).child(g.brief)))
      .child(div().flex_none().text_color(t.dim).child(place(top)))
      .child(div().flex_1().min_w(0).truncate().child(top.title))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(age(top.at, Date.now()))));
}

export function noticeBar(view, t) {
  const jira = Boolean(JIRA.list || JIRA.error); // neither without jira-arriba
  return h_flex().id("notice-bar").size_full().px(6).gap(6).items_center().bg(t.background).border_t(1).border_color(t.border)
    .text_size(12).text_color(t.foreground)
    .on_mouse_down("left", (e) => { view.bar = e.bounds ?? null; })
    .child(siteButton(view, t, "github"))
    .when(jira, (el) => el.child(div().w(1).h(16).flex_none().bg(t.border)).child(siteButton(view, t, "jira")));
}

// An issue's updates open once the pointer rests on its row and stay until it rests on another,
// since the rows above move as they open.
function notice(view, t, site, n, group, now) {
  const hot = view.hot === n.id;
  const jira = n.type === "Jira";
  const updates = n.updates ?? [];
  const shown = view.shown === n.id && updates.length > 0;
  const keyW = jira ? 74 : 110;
  return v_flex().id(`notice-${n.id}`).flex_none().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
    .when(!jira, (el) => el.tooltip(`${n.repo} · ${n.title}`))
    .on_hover((over, cx) => {
      if (over) view.hot = n.id; else if (view.hot === n.id) view.hot = null;
      if (over) cx.timer.after(REST_MS, (cx) => { if (view.hot === n.id) { view.shown = n.id; cx.notify(); } });
      cx.notify();
    })
    .on_click((_e, cx) => { open(n.link); read(cx, site, [n]); })
    .child(h_flex().h(ROW_H).pl(24).pr(8).gap(8).items_center()
      .child(glyph(n).text_color(color(t, group)))
      .child(div().w(keyW).flex_none().truncate().text_color(t.muted).child(place(n)))
      .child(h_flex().flex_1().min_w(0).gap(5)
        .child(div().min_w(0).when(Boolean(n.detail) && !shown, (el) => el.max_w(300)).truncate().child(n.title))
        .when(Boolean(n.detail) && !shown, (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${n.detail}`))))
      .when(group !== "releases", (el) => el.child(div().flex_none().max_w(150).truncate().text_size(11).text_color(t.dim).child(n.reason)))
      .when(updates.length > 1, (el) => el.child(div().flex_none().text_size(11).text_color(t.muted).child(`+${updates.length - 1}`)))
      .child(h_flex().w(28).flex_none().justify_end().text_size(11).text_color(t.dim)
        .child(hot ? h_flex().id(`read-${n.id}`).size(20).items_center().justify_center().rounded(5).hover((s) => s.bg(t.selected).text_color(t.foreground))
          .tooltip("Mark read without opening").on_click((_e, cx) => { cx.stop_propagation(); read(cx, site, [n]); })
          .child(svg("mods/fleet/dismiss.svg").size(12)) : age(n.at, now))))
    .when(shown, (el) => el.child(v_flex().pl(24 + 13 + 8 + keyW + 8).pr(16).pb(8).gap(8).text_size(12).text_color(t.muted)
      .children(updates.map((u) => v_flex().w_full().gap(3).child(div().text_color(t.dim).child(`${u.by} · ${u.kind} · ${age(u.at, now)}`))
        .children(u.lines.map((line) => div().w_full().child(line)))))));
}

// Whose issues to list, each with its count, and how many days back.
function jiraFilters(t) {
  const { off, days } = jiraView();
  const chip = (id, label, on, tip, act) => div().id(`jira-${id}`).flex_none().px(7).py(2).rounded(5).text_size(11.5).cursor_pointer().tooltip(tip)
    .text_color(on ? t.foreground : t.dim).when(on, (el) => el.bg(t.selected)).hover((s) => s.text_color(t.foreground))
    .on_click((_e, cx) => { act(); cx.notify(); }).child(label);
  const tips = { assigned: "Issues assigned to you", reported: "Issues you reported, assigned to someone else", watching: "Issues you only watch" };
  const count = (role) => (JIRA.list ?? []).filter((n) => n.role === role).length;
  return h_flex().h(FILTER_H).flex_none().px(10).gap(4).items_center().border_b(1).border_color(t.border)
    .children(JIRA_ROLES.map((role) => chip(role, `${role[0].toUpperCase()}${role.slice(1)} ${count(role)}`, !off.includes(role), `${tips[role]}. What needs you always shows.`,
      () => setView({ off: off.includes(role) ? off.filter((r) => r !== role) : [...off, role] }))))
    .child(div().flex_1())
    .children(JIRA_SPANS.map((n) => chip(`${n}d`, `${n}d`, n === days, `Changes in the last ${n === 1 ? "day" : `${n} days`}`, () => setView({ days: n }))));
}

// The list a button opens. Opening a notification or dismissing it marks it read.
export function noticeList(view, t) {
  const now = Date.now();
  const shut = folded();
  const site = SITES[props().notices];
  const all = site.list() ?? [];
  const many = all.length >= 50 ? "+" : ""; // 50 are read at most
  const updates = all.reduce((sum, n) => sum + (n.updates?.length ?? 0), 0);
  const total = updates ? `${all.length}${many} issue${all.length > 1 ? "s" : ""} · ${updates} update${updates > 1 ? "s" : ""}` : `${all.length}${many} new`;
  const filters = props().notices === "jira";
  const groups = groupNotifications(all);
  const link = (id, label, tip, act) => div().id(id).flex_none().px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(label);
  const heading = (g) => h_flex().id(`group-${g.id}`).h(ROW_H).flex_none().px(8).gap(6).items_center().rounded(6).text_size(11.5).cursor_pointer()
    .on_click((_e, cx) => { setShared("fleet.githubFolded", shut.includes(g.id) ? shut.filter((id) => id !== g.id) : [...shut, g.id]); cx.notify(); })
    .child(svg(`mods/workspace-chrome/chevron-${shut.includes(g.id) ? "right" : "down"}.svg`).size(11).flex_none().text_color(t.dim))
    .child(div().font_medium().text_color(g.id === "needs" ? t.blocked : t.muted).child(g.label))
    .child(div().text_color(t.dim).child(String(g.items.length)))
    .child(div().flex_1())
    .child(link(`clear-${g.id}`, "mark all read", `Mark these ${g.items.length} read`, (cx) => read(cx, site, g.items)));
  const close = () => closeOverlay(props().overlay);
  const list = v_flex().id("notices").w_full().flex_none().overflow_hidden()
    .rounded(10).border_1().border_color(t.border).shadow_lg().bg(t.popover).text_color(t.foreground).text_size(12.5)
    .child(h_flex().h(HEAD_H).flex_none().pl(14).pr(8).gap(8).items_center().border_b(1).border_color(t.border)
      .child(div().font_semibold().child(site.name))
      .child(div().text_size(11.5).text_color(t.dim).child(total))
      .children(problem(t, site))
      .child(div().flex_1())
      .child(link("open-site", `open ${site.name}`, `Open ${site.name} in the browser`, () => { open(site.url()); close(); })))
    .when(filters, (el) => el.child(jiraFilters(t)))
    .child(div().relative().child(v_flex().id("notices-scroll").max_h(LIST_H - HEAD_H - (filters ? FILTER_H : 0) - 2).p(5).overflow_y_scroll()
      .when(!groups.length, (el) => el.child(h_flex().h(ROW_H).flex_none().px(8).items_center().text_color(t.dim).child("Nothing new")))
      .children(groups.flatMap((g) => [heading(g), ...(shut.includes(g.id) ? [] : g.items.map((n) => notice(view, t, site, n, g.id, now)))])))
      .child(Scrollbar.vertical("notices-scroll").absolute().inset_0()));
  return v_flex().w_full().h(LIST_H).child(div().id("notices-beside").flex_1().on_mouse_down("left", close)).child(list);
}
