import { div, svg } from "gpui-kit";
import { Scrollbar, h_flex, v_flex } from "gpui-base";
import { closeOverlay, exec, openOverlay, props, run, setShared, settings, shared, window } from "herdr";
import { AGENTS, agentList, dismissAgents } from "./agents.js";
import { agentFor, findAgent } from "./finder.js";
import { GITHUB, act, githubView, markAllRead, refresh, toAsk, toggleGithub } from "./github.js";
import { JIRA, jiraList, markJiraRead, setView, view as jiraView } from "./jira.js";
import { later } from "./later.js";
import { MATTERMOST, markChannelsRead } from "./mattermost.js";
import { openSignIn } from "./signin.js";
import { JIRA_ROLES, JIRA_SPANS, age, groupNotifications, initials, machineOf, visits, noticeKey, see, stateOf, unseen } from "./model.js";

const ROW_H = 28;
const HEAD_H = 38;
const FILTER_H = 32;
const LIST_H = 460;
const UPDATES_H = 260;
const LIST_SHARE = 0.75; // of the bar's width
const REST_MS = 200;
const LEAVE_MS = 300;
const JIRA_BLUE = "#2684FF", MATTERMOST_BLUE = "#5d89ea";
const GREEN = "#3fb950", RED = "#f85149", PURPLE = "#a371f7", BLUE = "#58a6ff"; // as GitHub colors them
const STATES = { open: GREEN, merged: PURPLE, closed: RED };
const ICONS = { PullRequest: "pull-request", Issue: "issue", Release: "release", CheckSuite: "checks", Discussion: "discussion", Jira: "jira", Mattermost: "mattermost" };

// Each has a button in the bar and a list of its own.
const SITES = {
  agents: { name: "Agents", logo: "icons/agent.svg", at: AGENTS, list: agentList, quiet: "none waiting", read: dismissAgents,
    go: (n) => { run("agent.focus", { terminal: n.address }); closeList(); } },
  github: { name: "GitHub", logo: "icons/gh.svg", at: GITHUB, list: () => GITHUB.list, url: () => "https://github.com/notifications", read: (items) => markAllRead(items.filter((n) => !n.read).map((n) => n.id)),
    old: () => (githubView().read ? (GITHUB.old ?? []).filter((n) => !GITHUB.list?.some((m) => m.id === n.id)) : []) },
  jira: { name: "Jira", logo: "mods/fleet/jira.svg", at: JIRA, list: jiraList, url: () => `https://${JIRA.site}/jira/your-work`, read: markJiraRead },
  mattermost: { name: "Mattermost", logo: "mods/fleet/mattermost.svg", at: MATTERMOST, list: () => MATTERMOST.list, url: () => MATTERMOST.url, read: markChannelsRead },
};

const open = (url) => exec("open", [url]).catch(() => {});
const folded = () => shared("fleet.githubFolded") ?? ["releases"];
const place = (n) => (n.type === "Jira" || n.type === "Mattermost" ? n.repo : n.repo.split("/").pop());
const number = (n) => (n.number ? `#${n.number}` : "");
const color = (t, group) => (group === "needs" ? t.blocked : t.dim);
const stateColor = (t, { state, done }) => (state ? STATES[state] ?? t[state] ?? t.muted : done ? t.done : t.foreground);
const glyph = (n) => svg(n.type === "Agent" ? "icons/agent.svg" : `mods/fleet/${ICONS[n.type] ?? "bell"}.svg`).size(13).flex_none();
const read = (site, items) => later(() => site.read(items));

function problem(t, site) {
  const { refused, error, why, declined } = site.at;
  const [text, tip] = declined ? [declined, declined] : refused ? (refused.startsWith("gh auth") ? ["can't mark read: gh needs the notifications scope", `Run: ${refused}`] : ["can't mark read", `${site.name}: ${refused}`])
    : error ? [error, why ?? error] : [];
  return text ? [div().id(`problem-${site.name}`).min_w(0).truncate().text_size(11).text_color(t.blocked).tooltip(tip).child(text)] : [];
}

// The open list, and what the pointer is over: a button or the list. Every copy of this mod shares it.
const OPEN = { overlay: null, site: null, over: null, fresh: new Set() };
// When something new last came for each site; its button pulses for PULSE_MS after.
const CAME = {};
export const PULSE_MS = 9000;
// A tint behind what needs you, which pulses while it is news.
export const glow = (color, radius, pulsing) => div().absolute().inset_0().rounded(radius).bg(color)
  .when(pulsing, (el) => el.loop("opacity", { from: 0.04, to: 0.2, period: 3000 })).when(!pulsing, (el) => el.opacity(0.09));

function look(id, items) {
  const all = shared("fleet.seenNotices") ?? {};
  const seen = see(items, all[id]);
  if (seen === all[id]) return;
  if (OPEN.site === id) for (const n of unseen(items, all[id])) OPEN.fresh.add(noticeKey(n));
  setShared("fleet.seenNotices", { ...all, [id]: seen });
}

// Notes what is new, and what you have seen: the open list, and an agent you are at. Returns
// whether a button has to be drawn again.
export function watchNotices(now = Date.now()) {
  let changed = false;
  for (const [id, site] of Object.entries(SITES)) {
    const list = site.list();
    if (!list) continue;
    if (OPEN.site === id || !shared("fleet.seenNotices")?.[id]) look(id, list);
    else if (window()?.active) look(id, list.filter((n) => n.focused));
    const was = CAME[id];
    const keys = unseen(list, shared("fleet.seenNotices")?.[id]).map(noticeKey);
    const came = keys.some((k) => !was?.keys.includes(k));
    const pulse = came ? now : was && now - was.at < PULSE_MS ? was.at : 0;
    if (came || keys.length !== (was?.keys.length ?? 0) || Boolean(was?.at) !== Boolean(pulse)) changed = true;
    CAME[id] = { keys, at: pulse };
  }
  return changed;
}

function closeList() {
  if (OPEN.overlay) closeOverlay(OPEN.overlay);
  OPEN.overlay = OPEN.site = null;
}

// A list left open by a reload of this mod is nobody's, so it closes itself.
export const closeStray = (overlay) => { if (OPEN.overlay !== overlay) closeOverlay(overlay); };

// Runs `rested` once the pointer has rested on `place`, and closes the list once it is over neither.
function track(place, cx, over, rested) {
  if (over) OPEN.over = place; else if (OPEN.over === place) OPEN.over = null;
  if (!over) cx.timer.after(LEAVE_MS, () => { if (!OPEN.over) closeList(); });
  else if (rested) cx.timer.after(REST_MS, () => { if (OPEN.over === place) rested(); });
}

// Opens above the bar, over the button. The overlay is as tall as the list can get, with the list at
// its foot, so the list stays by the bar as it grows and shrinks. A window, unlike a popup, leaves
// the keyboard with the terminal.
function openList(id, bar, button) {
  if (OPEN.site === id) return;
  closeList();
  const zoom = settings().zoom || 1;
  const across = bar ? bar.width / zoom : 960;
  const width = Math.max(Math.min(560, across - 16), across * LIST_SHARE);
  const height = Math.max(LIST_H + 80, Math.min(LIST_H + UPDATES_H, bar ? bar.y / zoom - 12 : Infinity));
  const at = bar && button ? { x: Math.max(bar.x + 8 * zoom, Math.min(button.x, bar.x + bar.width - (width + 8) * zoom)), y: bar.y - (height + 6) * zoom } : "pointer";
  OPEN.site = id;
  OPEN.fresh.clear();
  look(id, SITES[id].list() ?? []);
  OPEN.overlay = openOverlay({ mod: "fleet", kind: "window", frame: "none", width, height, at, props: { notices: id, height } });
}

// One site: how many unread notifications each group has, and the newest that matters most.
function siteButton(view, t, id) {
  const site = SITES[id];
  const list = site.list();
  const groups = groupNotifications(list ?? []);
  const fresh = unseen(list ?? [], shared("fleet.seenNotices")?.[id]);
  const urgent = groups.find((g) => g.id === "needs")?.items.find((n) => fresh.includes(n));
  const top = urgent ?? fresh[0] ?? groups[0]?.items[0];
  const tint = urgent ? t.blocked : t.accent;
  const dim = fresh.length ? t.foreground : t.dim;
  const lists = Boolean(top) || (["github", "jira"].includes(id) && Boolean(list)); // their lists also hold filters
  return h_flex().id(`bar-${id}`).relative().min_w(0).overflow_hidden().h(24).px(6).gap(10).items_center().rounded(6).when(lists || Boolean(site.url), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
    .when(Boolean(top), (el) => el.flex_1())
    .when(!lists && Boolean(site.url), (el) => el.tooltip(site.at.signedOut ? `Sign in to ${site.name}` : `Open ${site.name}`))
    .on_mouse_move((e) => { view.button = e.bounds; })
    .on_hover((over, cx) => track(id, cx, over, () => { if (lists) openList(id, view.bar, view.button); }))
    .on_click(() => { if (site.at.signedOut) openSignIn(); else if (lists) openList(id, view.bar, view.button); else if (site.url) open(site.url()); })
    .when(fresh.length > 0, (el) => el.child(glow(tint, 6, Boolean(CAME[id]?.at))))
    .child(svg(site.logo).size(14).flex_none().text_color(id === "jira" ? JIRA_BLUE : id === "mattermost" ? MATTERMOST_BLUE : top ? t.foreground : t.dim))
    .children(problem(t, site))
    .children(id === "github" ? [...GITHUB.acting.values()].slice(0, 1).map((doing) => progress(doing, ` ${doing.name}`)) : [])
    .when(!top && !site.at.error, (el) => el.child(div().flex_none().text_color(t.dim).child(list ? site.quiet ?? "nothing new" : "reading…")))
    .when(Boolean(top), (el) => el
      .when(fresh.length > 0, (el) => el.child(div().flex_none().px(6).rounded(5).bg(t.selected).text_color(tint).text_size(11).font_semibold().child(`${fresh.length} new`)))
      .children(groups.filter((g) => !fresh.length || g.id === "needs").map((g) => div().flex_none().text_color(fresh.length ? t.foreground : color(t, g.id)).child(g.brief)))
      .child(div().min_w(0).truncate().text_color(dim).child([place(top), number(top)].filter(Boolean).join(" ")))
      .child(div().flex_1().min_w(40).truncate().when(fresh.length > 0, (el) => el.font_medium()).child(top.title))
      .child(div().flex_none().text_size(11).text_color(dim).child(age(top.at, Date.now()))));
}

export function noticeBar(view, t) {
  const jira = Boolean(JIRA.list || JIRA.error); // neither without jira-arriba
  return h_flex().id("notice-bar").size_full().px(6).gap(6).items_center().bg(t.background).border_t(1).border_color(t.border)
    .text_size(12).text_color(t.foreground)
    .on_mouse_move((e) => { view.bar = e.bounds; })
    .child(siteButton(view, t, "agents"))
    .child(div().w(1).h(16).flex_none().bg(t.border))
    .child(siteButton(view, t, "github"))
    .when(jira, (el) => el.child(div().w(1).h(16).flex_none().bg(t.border)).child(siteButton(view, t, "jira")))
    .when(Boolean(MATTERMOST.url), (el) => el.child(div().w(1).h(16).flex_none().bg(t.border)).child(siteButton(view, t, "mattermost")));
}

const SURE_MS = 5000, DOUBLE_MS = 400;
const METHODS = { merge: "Merge", squash: "Squash", rebase: "Rebase" };

// Whether an open pull request's checks passed; nothing when it has none.
function checkMark(t, n) {
  const checks = ["open", "draft"].includes(n.status?.state) ? n.facts?.checks : null;
  const [src, color, tip] = { passed: ["mods/workspace-chrome/check.svg", GREEN, "All checks passed"], failed: ["mods/fleet/dismiss.svg", RED, "A check failed"], running: [null, t.working, "Checks are still running"] }[checks] ?? [];
  return h_flex().id(`checks-${n.id}`).w(14).h(16).flex_none().items_center().justify_center().when(Boolean(tip), (el) => el.tooltip(tip)
    .child(src ? svg(src).size(13).text_color(color) : div().size(7).rounded_full().bg(color)));
}

// What you can do to a pull request, at the commit it was last read at.
function acts(n) {
  const name = `${place(n)} ${number(n)}`;
  const { method, head, base } = n.merge ?? n.both ?? {};
  return [
    ...(n.approve ? [{ kind: "approve", head: n.approve, color: GREEN, width: 68, labels: { ask: "Approve", sure: "Confirm?" },
      tip: `Approve ${name} at ${n.approve.slice(0, 7)}`, sure: `Click again to approve ${name} on GitHub` }] : []),
    ...(n.both ? [{ kind: "both", head, method, color: PURPLE, width: 116, labels: { ask: "Approve & merge", sure: `Approve & ${method}?` },
      tip: `Approve ${name}, then ${method} it into ${base}, at ${head.slice(0, 7)}`, sure: `Click again to approve ${name} and ${method} it into ${base} on GitHub` }] : []),
    ...(n.merge ? [{ kind: "merge", head, method, color: PURPLE, width: 68, labels: { ask: "Merge", sure: `${METHODS[method]}?` },
      tip: `${METHODS[method]} ${name} into ${base} at ${head.slice(0, 7)}`, sure: `Click again to ${method} ${name} into ${base} on GitHub` }] : []),
  ];
}

const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
// What is being done to a pull request, such as "Merging…", then that it is done.
function progress({ step, now }, what = "") {
  const color = now.startsWith("Approv") ? GREEN : now.startsWith("Merg") ? PURPLE : BLUE;
  return h_flex().h(20).px(8).gap(6).flex_none().items_center().rounded(5).bg(`${color}2e`).text_color(color).text_size(11.5).font_medium()
    .child(step === "busy" ? div().w(10).frames(SPIN, 90) : div().w(10).child("✓")).child(`${now}${what}${step === "busy" ? "…" : ""}`);
}

const GAP = 6, PROGRESS_W = 104;
const fits = (label) => Math.min(190, 20 + Math.ceil(5.9 * label.length));
// A pull request's buttons. Once you pick one the others hide, but those after it keep their place, so that
// it stays under the pointer while it grows to the left; then the whole place shows the progress and takes any more clicks.
function actButtons(view, t, n, buttons) {
  const doing = GITHUB.acting.get(n.id), width = buttons.reduce((sum, b) => sum + b.width + GAP, -GAP);
  const picked = view.sure?.id === n.id ? buttons.find((b) => b.kind === view.sure.kind && b.head === view.sure.head) : null;
  const wide = picked ? Math.max(picked.width, fits(picked.labels.sure)) : 0;
  return h_flex().id(`acts-${n.id}`).w(Math.max(width, doing ? Math.max(PROGRESS_W, fits(doing.now) + 24) : wide)).flex_none().gap(GAP).justify_end().on_click((_e, cx) => cx.stop_propagation())
    .children(doing ? [progress(doing)] : (picked ? buttons.slice(buttons.indexOf(picked)) : buttons)
      .map((b) => (picked && b !== picked ? div().w(b.width).flex_none() : actButton(view, n, picked ? { ...b, width: wide } : b, b === picked, buttons))));
}

const LOOKS = "looks for the cause and tells you before it changes anything.";
// Behind the row's three dots, which count as the first click.
function moreActs(n) {
  const name = `${place(n)} ${number(n)}`, agent = agentFor(n);
  const where = agent?.address && (machineOf(agent.address) ?? "this Mac");
  const all = {
    look: { width: 74, label: "Investigate", method: agent,
      sure: agent?.address ? `Ask ${agent.name}?` : agent ? "Start an agent?" : agent === null ? "No copy of it here" : "Finding an agent…",
      tip: `Ask the agent that knows it best why the checks of ${name} fail`,
      surer: agent?.address ? `Click again to send it to "${agent.title}" on ${where}. It ${LOOKS}`
        : agent ? `No open agent knows ${name}. Click again to start one in ${agent.folder}. It ${LOOKS}`
          : agent === null ? "No agent knows it, and there is no clone of its repository beside your terminals' folders" : "Looking on every machine" },
    rabbit: { width: 56, label: "Review", tip: `Ask CodeRabbit to review what changed in ${name} since its last review, in a comment from you` },
    rebase: { width: 64, label: "Rebase", tip: `Ask Dependabot to rebase ${name}, in a comment from you` },
    rerun: { width: 124, label: "Re-run failed checks", tip: `Run the failed checks of ${name} again` },
  };
  return toAsk(n).map((kind) => ({ kind, head: n.head, color: BLUE, width: all[kind].width, labels: { ask: all[kind].label, sure: all[kind].sure }, tip: all[kind].tip, sure: all[kind].surer, method: all[kind].method, once: !all[kind].sure }));
}

// Takes a second click to act. A double click doesn't count as one.
function actButton(view, n, { kind, head, method, color, width, labels, tip, sure, once }, picked, buttons) {
  const press = (cx) => {
    if (!picked && !once) {
      const asked = view.sure = { id: n.id, kind, head, at: Date.now() };
      GITHUB.declined = null;
      cx.timer.after(SURE_MS, (cx) => { if (view.sure === asked) { view.sure = null; cx.notify(); } });
    } else if (kind === "look" && !method) {
      return;
    } else if (once || Date.now() - view.sure.at > DOUBLE_MS) {
      view.sure = view.more = null;
      view.doing = { ...view.doing, [n.id]: buttons }; // the same place until it is done
      act(n, kind, head, method);
    }
    cx.notify();
  };
  return h_flex().id(`${kind}-${n.id}`).w(width).h(20).flex_none().items_center().justify_center().rounded(5).border_1().border_color(color).text_size(11).font_medium()
    .when(picked, (el) => el.bg(color).text_color("#ffffff")).when(!picked, (el) => el.text_color(color).hover((s) => s.bg(`${color}26`)))
    .tooltip(picked ? sure : tip).on_click((_e, cx) => { cx.stop_propagation(); press(cx); }).child(picked ? labels.sure : labels.ask);
}

function reread(cx, n, again = false) {
  cx.spawn(async (cx) => {
    const unsure = await refresh(n, again);
    cx.notify();
    if (unsure && !again) cx.timer.after(2000, (cx) => reread(cx, n, true));
  });
}

const icon = (t, id, src, tip, act, on = false) => h_flex().id(id).when(on, (el) => el.bg(t.selected).text_color(t.foreground)).size(20).flex_none().items_center().justify_center().rounded(5).hover((s) => s.bg(t.selected).text_color(t.foreground))
  .tooltip(tip).on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(svg(src).size(12));

// The page itself, which is what to pass on: a pull request rather than the comment a click opens.
function copyLink(view, cx, n) {
  cx.write_to_clipboard(n.link.replace(/#.*$/, ""));
  view.copied = n.id;
  cx.notify();
  cx.timer.after(1500, (cx) => { if (view.copied === n.id) { view.copied = null; cx.notify(); } });
}

function notice(view, t, site, n, group, now) {
  const hot = view.hot === n.id;
  const doing = GITHUB.acting.get(n.id);
  const more = hot && !doing ? moreActs(n) : [], opened = more.length > 0 && view.more === n.id;
  const buttons = doing ? view.doing?.[n.id] ?? acts(n) : opened ? more : hot ? acts(n) : [];
  const jira = n.type === "Jira";
  const updates = n.updates?.length ?? 0;
  return h_flex().id(`notice-${n.id}`).relative().h(ROW_H).flex_none().pl(24).pr(8).gap(8).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
    .when(updates > 0 && view.shown === n.id, (el) => el.bg(t.selected))
    .when(!updates, (el) => el.tooltip(`${n.repo}${number(n)} · ${n.title}`))
    .on_hover((over, cx) => {
      if (over) view.hot = n.id; else if (view.hot === n.id) view.hot = null;
      if (!over && view.sure?.id === n.id) view.sure = null;
      if (!over && view.more === n.id) view.more = null;
      if (over) cx.timer.after(REST_MS, (cx) => {
        if (view.hot !== n.id) return;
        view.shown = n.id;
        reread(cx, n);
        cx.notify();
      });
      cx.notify();
    })
    .on_click(() => { if (site.go) return site.go(n); open(n.link); read(site, [n]); })
    .when(OPEN.fresh.has(noticeKey(n)), (el) => el.child(div().absolute().left(10).top(ROW_H / 2 - 3).size(6).rounded_full().bg(t.accent)))
    .child(glyph(n).text_color(jira ? JIRA_BLUE : n.type === "Mattermost" ? MATTERMOST_BLUE : n.status ? stateColor(t, n.status) : color(t, group)))
    .child(div().w(jira ? 74 : 110).flex_none().truncate().text_color(t.muted).child(place(n)))
    .when(n.type !== "Agent" && n.type !== "Mattermost" && !jira && group !== "releases", (el) => el.child(div().w(44).flex_none().text_color(t.dim).child(number(n))).child(checkMark(t, n)))
    .child(h_flex().flex_1().min_w(0).gap(5)
      .child(div().min_w(0).when(Boolean(n.detail), (el) => el.max_w(300)).truncate().child(n.title))
      .when(Boolean(n.detail), (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${n.detail}`))))
    .children(buttons.length ? [actButtons(view, t, n, buttons)] : [])
    .when(group !== "releases" && !buttons.length, (el) => el.child(div().flex_none().max_w(150).truncate().text_size(11).text_color(t.dim).child(n.reason)))
    .when(updates > 1, (el) => el.child(div().flex_none().text_size(11).text_color(t.muted).child(`+${updates - 1}`)))
    .child(h_flex().w(!hot ? 28 : Math.max(28, (n.read ? 0 : 20) + (n.link ? 24 : 0) + (more.length ? 24 : 0))).flex_none().justify_end().gap(4).text_size(11).text_color(t.dim)
      .children(!hot ? [age(n.at, now)] : [
        ...(more.length ? [icon(t, `more-${n.id}`, "mods/fleet/more.svg", opened ? "Back" : "More", (cx) => { view.more = opened ? null : n.id; view.sure = null; if (!opened && more.some((b) => b.kind === "look")) findAgent(n, () => { GITHUB.turn++; }); cx.notify(); }, opened)] : []),
        ...(n.link ? [icon(t, `copy-${n.id}`, view.copied === n.id ? "mods/workspace-chrome/check.svg" : "mods/fleet/copy.svg", view.copied === n.id ? "Copied" : "Copy link", (cx) => copyLink(view, cx, n))] : []),
        ...(n.read ? [] : [icon(t, `read-${n.id}`, "mods/fleet/dismiss.svg", site.go ? "Dismiss" : "Mark read without opening", () => read(site, [n]))])]));
}

const did = (kinds) => kinds.map((k) => k.replace(/^(moved|assigned) to/, "$1 it to")).join(", ").replace(/, ([^,]*)$/, " and $1");

function quote(t, lines) {
  return v_flex().w_full().pl(10).gap(4).border_l(2).border_color(t.input).text_color(t.foreground)
    .children(lines.map((line) => (line.startsWith("• ")
      ? h_flex().w_full().items_start().gap(6).child(div().flex_none().text_color(t.dim).child("•")).child(div().flex_1().min_w(0).child(line.slice(2)))
      : div().w_full().child(line))));
}

// A pull request's size, checks and review.
function facts(t, { added, removed, checks, review }) {
  const colors = { passed: GREEN, failed: RED, approved: GREEN, "changes requested": RED };
  return h_flex().flex_none().gap(10).text_size(11.5).text_color(t.muted)
    .child(h_flex().gap(5).child(div().text_color(GREEN).child(`+${added}`)).child(div().text_color(RED).child(`−${removed}`)))
    .when(Boolean(checks), (el) => el.child(div().text_color(colors[checks] ?? t.muted).child(`checks ${checks}`)))
    .when(Boolean(review), (el) => el.child(div().text_color(colors[review] ?? t.muted).child(review)));
}

// The updates of the item the pointer last rested on. They go above the rows: the list grows upward
// from the bar, so there they move no row under the pointer.
function summary(t, n, now) {
  const id = `updates-${n.id}`;
  return div().relative().flex_none().border_b(1).border_color(t.border)
    .child(v_flex().id(id).max_h(Math.min(UPDATES_H, props().height - LIST_H)).px(14).py(12).gap(12).overflow_y_scroll()
      .child(h_flex().w_full().flex_none().items_start().gap(10)
        .child(div().flex_1().min_w(0).text_size(14).font_semibold().child(n.title))
        .child(div().flex_none().pt(2).text_color(t.dim).child([place(n), number(n)].filter(Boolean).join(" ")))
        .child(div().flex_none().mt(1).px(7).py(1).rounded(5).text_size(11).font_medium().bg(t.selected).text_color(stateColor(t, n.status)).child(n.status.name)))
      .when(Boolean(n.facts), (el) => el.child(facts(t, n.facts)))
      .children(visits(n.updates).map((v) => h_flex().w_full().flex_none().items_start().gap(9)
        .child(h_flex().size(24).flex_none().items_center().justify_center().rounded_full().bg(t.selected).text_size(10).font_semibold().text_color(t.muted).child(initials(v.by)))
        .child(v_flex().flex_1().min_w(0).pt(3).gap(7)
          .child(h_flex().w_full().gap(5)
            .child(div().flex_none().font_medium().child(v.by))
            .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(did(v.kinds)))
            .child(div().flex_none().text_size(11).text_color(t.dim).child(age(v.at, now))))
          .children(v.comments.map((lines) => quote(t, lines)))))))
    .child(Scrollbar.vertical(id).absolute().inset_0());
}

const filterRow = (t) => h_flex().h(FILTER_H).flex_none().px(10).gap(4).items_center().border_t(1).border_color(t.border);
const chipOf = (t) => (id, label, on, tip, act) => div().id(`filter-${id}`).flex_none().px(7).py(2).rounded(5).text_size(11.5).cursor_pointer().tooltip(tip)
  .text_color(on ? t.foreground : t.dim).when(on, (el) => el.bg(t.selected)).hover((s) => s.text_color(t.foreground))
  .on_click((_e, cx) => { act(); cx.notify(); }).child(label);

const STATE_TIPS = { open: "Open pull requests and issues, and drafts", merged: "Merged pull requests", closed: "Closed issues, and pull requests closed without merging" };
function githubFilters(t, old, all) {
  const on = githubView(), chip = chipOf(t);
  const count = (state) => all.filter((n) => stateOf(n) === state).length;
  return filterRow(t)
    .child(chip("unread", `Unread ${GITHUB.list?.length ?? 0}`, on.unread, "Notifications you haven't read", () => toggleGithub("unread")))
    .child(chip("read", on.read && GITHUB.old ? `Read ${old.length}` : "Read", on.read, "The read ones among your newest 50, in the order they came", () => toggleGithub("read")))
    .child(div().flex_1())
    .children(Object.entries(STATE_TIPS).map(([state, tip]) => chip(state, `${state[0].toUpperCase()}${state.slice(1)} ${count(state)}`, on[state], tip, () => toggleGithub(state))));
}

// Whose issues to list, each with its count, and how many days back.
function jiraFilters(t) {
  const { off, days } = jiraView(), chip = chipOf(t);
  const tips = { assigned: "Issues assigned to you", reported: "Issues you reported, assigned to someone else", watching: "Issues you only watch" };
  const count = (role) => (JIRA.list ?? []).filter((n) => n.role === role).length;
  return filterRow(t)
    .children(JIRA_ROLES.map((role) => chip(role, `${role[0].toUpperCase()}${role.slice(1)} ${count(role)}`, !off.includes(role), `${tips[role]}. What needs you always shows.`,
      () => setView({ off: off.includes(role) ? off.filter((r) => r !== role) : [...off, role] }))))
    .child(div().flex_1())
    .children(JIRA_SPANS.map((n) => chip(`${n}d`, `${n}d`, n === days, `Changes in the last ${n === 1 ? "day" : `${n} days`}`, () => setView({ days: n }))));
}

// The list of one site. Opening a notification or dismissing it marks it read.
export function noticeList(view, t) {
  const now = Date.now();
  const shut = folded();
  const site = SITES[props().notices];
  const jira = props().notices === "jira", filters = jira || props().notices === "github";
  const old = site.old?.() ?? [], unread = jira || !filters || githubView().unread;
  const news = unread ? site.list() ?? [] : [];
  const all = [...news, ...old];
  const passes = (n) => jira || !filters || (githubView()[stateOf(n)] ?? true), hidden = all.filter((n) => !passes(n)).length;
  const many = news.length >= 50 ? "+" : ""; // 50 are read at most
  const updates = all.reduce((sum, n) => sum + (n.updates?.length ?? 0), 0);
  const total = site.go ? `${all.length} waiting` : jira && updates ? `${all.length}${many} issue${all.length > 1 ? "s" : ""} · ${updates} update${updates > 1 ? "s" : ""}` : [unread && (news.length > 0 || !old.length) && `${news.length}${many} new`, old.length > 0 && `${old.length} read`, hidden > 0 && `${hidden} hidden`].filter(Boolean).join(" · ");
  const shown = all.find((n) => n.id === view.shown && n.updates?.length && passes(n));
  const past = old.filter(passes);
  const groups = [...groupNotifications(news.filter(passes)), ...(past.length ? [{ id: "read", label: "Read", items: past }] : [])];
  const link = (id, label, tip, act) => div().id(id).flex_none().px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(label);
  const heading = (g) => h_flex().id(`group-${g.id}`).h(ROW_H).flex_none().px(8).gap(6).items_center().rounded(6).text_size(11.5).cursor_pointer()
    .on_click((_e, cx) => { setShared("fleet.githubFolded", shut.includes(g.id) ? shut.filter((id) => id !== g.id) : [...shut, g.id]); cx.notify(); })
    .child(svg(`mods/workspace-chrome/chevron-${shut.includes(g.id) ? "right" : "down"}.svg`).size(11).flex_none().text_color(t.dim))
    .child(div().font_medium().text_color(g.id === "needs" ? t.blocked : t.muted).child(g.label))
    .child(div().text_color(t.dim).child(String(g.items.length)))
    .child(div().flex_1())
    .when(g.id !== "read", (el) => el.child(link(`clear-${g.id}`, site.go ? "dismiss all" : "mark all read", `${site.go ? "Dismiss" : "Mark"} these ${g.items.length}${site.go ? "" : " read"}`, () => read(site, g.items))));
  const list = v_flex().id("notices").w_full().flex_none().overflow_hidden()
    .on_hover((over, cx) => track("list", cx, over))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation()) // a press would drag the window
    .rounded(10).border_1().border_color(t.border).shadow_lg().bg(t.popover).text_color(t.foreground).text_size(12.5)
    .child(h_flex().h(HEAD_H).flex_none().pl(14).pr(8).gap(8).items_center().border_b(1).border_color(t.border)
      .child(div().font_semibold().child(site.name))
      .child(div().text_size(11.5).text_color(t.dim).child(total))
      .children(problem(t, site))
      .child(div().flex_1())
      .when(Boolean(site.url), (el) => el.child(link("open-site", `open ${site.name}`, `Open ${site.name} in the browser`, () => { open(site.url()); closeList(); }))))
    .when(Boolean(shown), (el) => el.child(summary(t, shown, now)))
    .child(div().relative().child(v_flex().id("notices-scroll").max_h(LIST_H - HEAD_H - (filters ? FILTER_H : 0) - 2).p(5).overflow_y_scroll()
      .when(!groups.length, (el) => el.child(h_flex().h(ROW_H).flex_none().px(8).items_center().text_color(t.dim).child(filters && !jira && !GITHUB.old && githubView().read ? "Reading…" : hidden ? "Hidden by the filters below" : "Nothing new")))
      .children(groups.flatMap((g) => [heading(g), ...(shut.includes(g.id) ? [] : g.items.map((n) => notice(view, t, site, n, g.id, now)))])))
      .child(Scrollbar.vertical("notices-scroll").absolute().inset_0()))
    .when(filters, (el) => el.child(jira ? jiraFilters(t) : githubFilters(t, old, all)));
  return v_flex().w_full().h(props().height).child(div().id("notices-beside").flex_1().on_mouse_down("left", closeList)).child(list);
}
