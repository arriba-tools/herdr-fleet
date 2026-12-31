import { View, div, svg } from "gpui-kit";
import { InputState, Input, v_flex, h_flex } from "gpui-base";
import { hc, exec, run, theme, props, closeOverlay, terminals, agents, checking, window, panes, shared, setShared, setBadge, playSound, notify } from "herdr";
import { fleet, counts, age, columns, resting, settings, SETTINGS, busyness, order, jobs, capacity, alerts, span, brief, usageSummary, tokens, until, clock, weekday, price, thousands, instanceRows, costTotals, monthName, gpuTip, lowBattery, dollars, waitLabel, waitProgress, placeWaits, diskFree, diskTip } from "./model.js";
import { LAST, LOW, HISTORY, HISTORY_KEEP, SAMPLES, sample } from "./cpu.js";
import { CREDITS, readCredits } from "./credits.js";
import { USAGE, readUsage } from "./usage.js";
import { EC2, profile, costs, readInstances, readCosts } from "./ec2.js";
import { GITHUB, readGithub } from "./github.js";
import { JIRA, readJira } from "./jira.js";
import { MATTERMOST, readMattermost, signOut } from "./mattermost.js";
import { SignIn, openSignIn } from "./signin.js";
import { AGENTS, readAgents } from "./agents.js";
import { doLater } from "./later.js";
import { POWER, measured, powerCost, priceAt, setPrice, tickPower, watts } from "./power.js";
import { PULSE_MS, closeStray, glow, noticeBar, noticeList, watchNotices } from "./notices.js";

const MACHINES_EVERY = 30000;
const CARD_W = 340;
const cents = (rate) => (rate ? String(Math.round(rate * 1000) / 10) : "");
const WATTS = "#d8cc96", COST = "#8fc99d"; // soft yellow and green
const PANE_W = 400;
const METER_H = 24;
const JOBS_SHOWN = 5;
const EC2_ROWS_H = 172;
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

const EC2_CONSOLE = "https://console.aws.amazon.com/ec2/home#Instances:";

const stop = (_e, cx) => cx.stop_propagation();
const open = (url) => exec("open", [url]).catch(() => {});
const pct = (v) => (v == null ? "–" : `${Math.round(v)}%`);
const fade = (c) => String(c).slice(0, 7) + "8c";
const since = (at, now) => (now - at < 60000 ? "just now" : `${age(at, now)} ago`);
const conf = () => settings(shared("fleet.settings"));
const pulses = (machine) => Date.now() - LOW.get(machine) < PULSE_MS;
const ALERT = { at: 0, badge: null, seen: new Set(), seeded: false }; // one per build, shared by its copies

export default class Fleet extends View {
  init(_props, cx) {
    if (props()?.usage) return this.initUsage(cx);
    if (props()?.github || props()?.notices) return this.initGithub(cx);
    if (props()?.signin) { this.mode = "signin"; this.form = new SignIn(cx); return; }
    this.list = null;
    this.here = "this computer";
    this.width = 0;
    this.round = 0;
    this.tune = false;
    this.mode = props()?.overlay ? "window" : props()?.column ? "column" : "pane";
    this.docked = this.mode !== "window";
    this.handle = cx.focus_handle();
    if (!this.docked) this.handle.focus();
    if (checking()) return;
    const aws = (cx) => this.readAws(conf().awsOff, false, cx);
    cx.spawn(async (cx) => {
      try { this.here = (await exec("hostname", ["-s"])).stdout.trim() || this.here; } catch {}
      await this.machines();
      cx.notify();
      this.cpu(cx);
      aws(cx);
    });
    cx.timer.every(60000, aws);
    if (this.mode === "pane") cx.timer.after(250, () => this.settle());
    cx.timer.every(1000, (cx) => {
      if (window()?.visible !== false && Date.now() - this.round >= conf().every * 1000) this.cpu(cx);
      this.alert();
      if (this.list && window()?.visible !== false) cx.spawn(async (cx) => { if (await tickPower(this.list)) cx.notify(); });
      const pulsing = [...LOW.keys()].filter(pulses).length;
      if (pulsing !== this.pulsing) { this.pulsing = pulsing; cx.notify(); }
    });
    cx.timer.every(MACHINES_EVERY, (cx) => cx.spawn(async (cx) => { await this.machines(); cx.notify(); }));
  }

  // The bar of agents and of GitHub and Jira notifications, and the list it opens.
  initGithub(cx) {
    this.mode = props()?.notices ? "notices" : "github";
    if (checking()) return;
    const poll = () => { readGithub(); readJira(); readMattermost(); };
    poll();
    cx.timer.every(15000, poll);
    if (this.mode === "github") doLater(cx);
    cx.timer.every(this.mode === "github" ? 500 : 100, (cx) => {
      if (this.mode === "github") readAgents(); else closeStray(props().overlay);
      const turn = GITHUB.turn + JIRA.turn + MATTERMOST.turn + AGENTS.turn;
      const news = this.mode === "github" && watchNotices();
      if (news || turn !== this.turn) { this.turn = turn; cx.notify(); }
    });
  }

  initUsage(cx) {
    this.mode = "usage";
    this.list = null;
    this.here = "this computer";
    if (checking()) return;
    const round = (cx) => cx.spawn(async (cx) => {
      await this.machines();
      cx.notify();
      await Promise.all(this.list.filter((m) => m.state === "connected").map(async (m) => { if (await readUsage(m.name)) cx.notify(); }));
    });
    cx.spawn(async (cx) => {
      try { this.here = (await exec("hostname", ["-s"])).stdout.trim() || this.here; } catch {}
      cx.notify();
    });
    const credits = (cx) => cx.spawn(async (cx) => { if (await readCredits()) cx.notify(); });
    round(cx);
    credits(cx);
    cx.timer.every(60000, (cx) => { round(cx); credits(cx); });
  }

  usageView(t) {
    const now = Date.now();
    const today = USAGE.get(null)?.today ?? [...USAGE.values()].map((u) => u.today).filter(Boolean).sort().pop();
    const s = today ? usageSummary(USAGE, today) : null;
    const at = Math.max(0, ...[...USAGE.values()].map((u) => u.at ?? 0));
    const root = v_flex().size_full().px(16).py(8).gap(5).border_t(1).border_color(t.border).text_size(12).text_color(t.foreground)
      .child(h_flex().h(18).flex_none().items_center().justify_between().text_size(11.5).text_color(t.dim)
        .child(div().font_medium().child("Usage"))
        .child(div().child(!at ? "reading…" : now - at < 60000 ? "just now" : `${age(at, now)} ago`)));
    if (!s) return root;
    const peak = Math.max(1, ...s.week.map((d) => d.tokens));
    return root
      .children(s.accounts.map((a) => this.account(t, a, now)))
      .children([...CREDITS].map(([name, c]) => this.credit(t, name, c, now)))
      .child(h_flex().h(18).flex_none().gap(6).items_center().text_size(11.5)
        .child(h_flex().id("usage-today").gap(5).items_center()
          .tooltip(`${Math.round(s.cached * 100)}% of today's tokens were cache reads; the model wrote ${tokens(s.out)}`)
          .child(div().text_color(t.dim).child("Today")).child(div().child(tokens(s.today))))
        .child(div().flex_1())
        .child(h_flex().h(14).gap(2).items_end().children(s.week.map((d, i) =>
          div().id(`usage-${d.day}`).w(5).h(Math.max(2, Math.round((d.tokens / peak) * 14))).rounded(1)
            .bg(i === s.week.length - 1 ? t.done : t.muted).tooltip(`${weekday(d.day)}: ${tokens(d.tokens)} tokens`))))
        .child(div().text_color(t.dim).child("7 days")).child(div().child(tokens(s.weekTotal))));
  }

  gauge(t, v) {
    const color = v == null ? t.dim : v >= 90 ? t.blocked : v >= 70 ? t.working : t.done;
    return div().h(4).rounded(2).bg(t.raised).child(div().h_full().rounded(2).bg(color).w(`${v ?? 0}%`));
  }

  // A prepaid account: what is left, what this month took, and how much of the credit is used up.
  credit(t, name, { left, total, month, day, at, error }, now) {
    const money = (v) => price(v * 100);
    const used = left != null && total ? Math.min(100, (1 - left / total) * 100) : null;
    const tip = [left != null && total ? `${money(left)} left of ${money(total)}` : null, day != null ? `${money(day)} today` : null, at ? `read ${since(at, now)}` : null, error].filter(Boolean).join(" · ");
    return h_flex().flex_none().gap(14).items_start()
      .child(div().w(78).h(15).line_height("15px").flex_none().truncate().text_color(t.muted).child(name))
      .child(v_flex().id(`credit-${name}`).flex_1().min_w(0).gap(3).tooltip(tip)
        .child(h_flex().h(15).line_height("15px").gap(5).items_center().text_size(11)
          .child(div().flex_none().text_color(left == null ? t.dim : t.foreground).child(left == null ? "–" : money(left)))
          .child(div().flex_none().text_size(10.5).text_color(t.dim).child("left"))
          .child(div().flex_1().min_w(0).truncate().text_right().text_color(error ? t.blocked : t.dim).child(error ? "can't read" : month != null ? `${money(month)} in ${monthName(new Date(now).toISOString().slice(0, 7)).slice(0, 3)}` : "")))
        .child(this.gauge(t, used)));
  }

  // The 7d and 5h windows side by side, each with its reset; a reading whose reset has passed shows
  // a dash. 7d comes first so its labels line up; without a 5h window it takes the row.
  account(t, a, now) {
    const cell = ([label, pct, reset]) => {
      const gone = reset != null && reset * 1000 < now;
      const v = pct == null || gone ? null : Math.min(100, pct);
      return v_flex().id(`acct-${a.name}-${label}`).flex_1().min_w(0).gap(3)
        .tooltip(reset && !gone ? `${label} window resets ${clock(reset * 1000, now)}` : `${label} window: no current reading`)
        .child(h_flex().h(15).line_height("15px").gap(5).items_center().text_size(11)
          .child(div().flex_none().text_size(10.5).text_color(t.dim).child(label))
          .child(div().flex_none().text_color(v == null ? t.dim : t.foreground).child(v == null ? "–" : `${Math.round(v)}%`))
          .child(div().flex_1().min_w(0).truncate().text_right().text_color(t.dim).child(reset && !gone ? until(reset - now / 1000) : "")))
        .child(this.gauge(t, v));
    };
    const tip = [
      a.extra != null ? `extra usage ${Math.round(a.extra)}%` : null,
      a.fable != null ? `Fable this week ${Math.round(a.fable)}%` : null,
      `read ${now - a.at < 60000 ? "just now" : `${age(a.at, now)} ago`}`,
    ].filter(Boolean).join(" · ");
    return h_flex().flex_none().gap(14).items_start()
      .child(div().id(`acct-${a.name}`).w(78).h(15).line_height("15px").flex_none().truncate().text_color(t.muted).tooltip(tip).child(a.name))
      .children([["7d", a.seven, a.sevenReset], ["5h", a.five, a.fiveReset]].filter(([, pct, reset]) => pct != null || reset != null).map(cell));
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

  // Runs while Herdr is hidden too, since that is when a badge or a sound helps. Every copy ticks;
  // ALERT.at lets one of them act per second.
  alert() {
    if (!this.list || Date.now() - ALERT.at < 900) return;
    ALERT.at = Date.now();
    const on = conf().alerts === "on";
    const all = fleet(this.list, terminals()).flatMap((m) => m.agents.map((a) => ({ ...a, machine: m.name ?? this.here })));
    const blocked = on ? all.filter((a) => a.status === "blocked").length : 0;
    const badge = blocked ? String(blocked) : "";
    if (badge !== ALERT.badge) { ALERT.badge = badge; setBadge(badge); }
    const due = alerts(this.list, all, ALERT.seen, !ALERT.seeded);
    ALERT.seeded = true;
    if (!on || !due.length) return;
    for (const { machine: m, agent: a } of due) {
      if (m) notify({ title: `${m.name} is ${m.state.replace("_", " ")}`, body: "hc lost its connection to it.", level: "warning",
        action: { name: "app.settings", args: { section: "machines" } } });
      else notify({ title: `Still blocked: ${a.label}`, body: [a.machine, a.msg, `${age(a.since)} ago`].filter(Boolean).join(" · "), level: "warning",
        action: agents().some((x) => x.address === a.address) ? { name: "agent.focus", args: { terminal: a.address } } : { name: "terminal.peek", args: { terminal: a.address } } });
    }
    playSound("blocked");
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
    if (this.mode === "usage") return this.usageView(t);
    if (this.mode === "signin") return this.form.render(t);
    if (this.mode === "github") return noticeBar(this, t);
    if (this.mode === "notices") return noticeList(this, t);
    const c = conf();
    let cards = this.list ? fleet(this.list, terminals()) : [];
    if (c.offline === "hide") cards = cards.filter((m) => m.state === "connected");
    cards = order(cards, c.sort, c.dir[c.sort], (m) => busyness(HISTORY.get(m.name), LAST.get(m.name)), (m) => m.name ?? this.here);
    const all = counts(cards.flatMap((m) => m.agents));
    this.waits = placeWaits(cards, LAST);
    const n = this.width ? Math.max(1, Math.floor((this.width - 16) / (CARD_W + 12))) : 3;
    this.wide = !this.width || this.width / n >= CARD_W + 30;
    const cols = columns(cards, n, (m) => 5 + this.shown(m, c).length + m.programs.length + Math.min(JOBS_SHOWN, this.jobs(m.name).length));
    const cap = capacity(cards, LAST);
    const body = !this.list
      ? div().p(16).text_color(t.dim).child("Reading the machines…")
      : h_flex().items_start().gap(12).p(this.docked ? 10 : 14).children(cols.map((col) => v_flex().flex_1().min_w(0).gap(12).children(col.map((m) => this.card(t, m, c)))));
    return v_flex().id("fleet").track_focus(this.handle).size_full().min_h(0).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .when(this.mode === "column", (el) => el.border_l(1).border_color(t.border))
      .on_size_change((size, cx) => { if (Math.abs(size.width - this.width) > 1) { this.width = size.width; this.narrow(); cx.notify(); } })
      .on_key_down((e) => { if (e.key === "escape" && !this.docked) closeOverlay(props().overlay); })
      .child(this.header(t, cards, all, c))
      .when(this.tune, (el) => el.child(this.panel(t, c)))
      .when(Boolean(cap), (el) => el.child(this.spare(t, c, cap, cards.flatMap((m) => m.agents).filter((a) => this.rests(a)).length)))
      .child(div().id("fleet-scroll").flex_1().min_h(0).overflow_y_scrollbar().child(body))
      .when(Boolean(EC2.names?.length), (el) => el.child(this.instances(t, c)));
  }

  // A section under the cards: its title, picks and toggles, a summary at the right, then its rows.
  strip(t, c, { title, key, site, url, picks = [], toggles, summary, rows }) {
    return v_flex().flex_none().px(this.docked ? 12 : 16).py(8).gap(4).border_t(1).border_color(t.border).text_size(12)
      .child(h_flex().flex_none().min_h(18).gap(8).items_start().justify_between().text_size(11.5).line_height("18px").text_color(t.dim)
        .child(h_flex().flex_1().min_w(0).flex_wrap().gap_x(2).items_center()
          .child(div().id(`${key}-open`).mr(6).font_medium().cursor_pointer().hover((s) => s.text_color(t.foreground))
            .tooltip(`Open ${site}`).on_click(() => open(url)).child(title))
          .children(picks)
          .children(toggles.filter(Boolean).map((o, i) => div().id(`${o.key}-toggle`).ml(i || picks.length ? 6 : 0).text_size(11).cursor_pointer().hover((s) => s.text_color(t.foreground))
            .tooltip(o.tip)
            .on_click((_e, cx) => { setShared("fleet.settings", { ...c, [o.key]: c[o.key] === "hide" ? "show" : "hide" }); o.then?.(cx); })
            .child(o.text))))
        .child(div().flex_none().child(summary.filter(Boolean).join(" · "))))
      .children(rows);
  }

  dot(t, color) {
    return div().size(9).flex_none().rounded(5).when(Boolean(color), (el) => el.bg(color)).when(!color, (el) => el.border_1().border_color(t.dim));
  }

  // A name with its figure at the right, and a bar below when it has a limit.
  figure(t, id, name, text, tip, share) {
    return v_flex().id(id).flex_1().min_w(0).gap(3).tooltip(tip)
      .child(h_flex().h(15).line_height("15px").gap(5).items_center().text_size(11)
        .child(div().flex_none().text_size(10.5).text_color(t.dim).child(name))
        .child(div().flex_1().min_w(0).truncate().text_right().child(text)))
      .when(share != null, (el) => el.child(this.gauge(t, Math.min(100, share * 100))));
  }

  // Two to a row unless the view is wide.
  pairs(cells) {
    const per = this.width >= 600 ? cells.length : 2;
    return cells.filter((_, i) => i % per === 0).map((_, i) => h_flex().flex_none().pt(2).gap(14).items_start().children(cells.slice(i * per, (i + 1) * per)));
  }

  readAws(off, force, cx) {
    cx.spawn(async (cx) => {
      if (await readInstances(off, force)) cx.notify();
      if (conf().cost === "show" && (await readCosts(off))) cx.notify();
    });
  }

  // What EC2 cost this month and last in every region, before credits.
  cost(t, picked, now) {
    const s = costTotals(costs(), picked.map((p) => p.name));
    const line = (id, text) => div().id(id).h(18).truncate().text_size(11).text_color(t.muted).child(text);
    const failed = s.errors.map((p) => line(`cost-error-${p.name}`, `${p.name}: no cost, ${p.error}`));
    if (!s.now) return failed.length || !picked.some((p) => p.at && !p.error) ? failed : [line("cost-reading", "Reading cost…")];
    const month = monthName(s.now.month);
    const cell = (name, cents, tip) => this.figure(t, `cost-${name}`, name, price(cents), tip);
    return [...failed, ...this.pairs([
      cell(month, s.now.total, `EC2 so far in ${month}, all regions, before credits · read ${since(s.at, now)}, every 6 hours`),
      ...(s.before ? [cell(monthName(s.before.month), s.before.total, `EC2 in all of ${monthName(s.before.month)}, before credits`)] : []),
      cell("Compute", s.now.compute, `${thousands(s.now.hours)} instance-hours in ${month}`),
      cell("Storage & other", s.now.storage + s.now.other, `In ${month}: volumes and snapshots ${price(s.now.storage)} · data transfer and the rest ${price(s.now.other)}`),
    ])];
  }

  instances(t, c) {
    const now = Date.now();
    const picked = EC2.names.filter((n) => !c.awsOff.includes(n)).map(profile);
    const all = instanceRows(picked);
    const read = picked.filter((p) => p.at && !p.error);
    const again = (off, cx) => this.readAws(off, true, cx);
    const pick = (name) => {
      const on = !c.awsOff.includes(name);
      const off = on ? [...c.awsOff, name] : c.awsOff.filter((n) => n !== name);
      return div().id(`ec2-pick-${name}`).px(7).h(18).flex().items_center().rounded(4).text_size(11).cursor_pointer()
        .text_color(on ? t.foreground : t.dim).when(on, (el) => el.bg(t.selected)).hover((s) => s.text_color(t.foreground))
        .tooltip(on ? `Showing ${name}. Click to leave it out` : `Click to show ${name}`)
        .on_click((_e, cx) => { setShared("fleet.settings", { ...c, awsOff: off }); if (!on) again(off, cx); })
        .child(name);
    };
    const count = (state) => all.filter((i) => i.state === state).length;
    const failed = (p) => {
      const last = p.at ? `read ${since(p.at, now)}` : null;
      return div().id(`ec2-profile-${p.name}`).h(18).truncate().text_size(11).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .tooltip(p.fix ? `Run ${p.fix}, then click to read again` : `${p.error}. Click to read again`)
        .on_click((_e, cx) => again(c.awsOff, cx))
        .child([`${p.name}: ${p.error}`, last, p.fix].filter(Boolean).join(" · "));
    };
    const row = (i) => {
      const off = i.state === "stopped";
      const time = age(i.since, now);
      return h_flex().id(`ec2-${i.id}`).h(18).flex_none().gap(8).items_center()
        .tooltip([i.id, i.zone, i.profile, i.state, i.since && `${off ? "stopped" : "launched"} ${since(i.since, now)}`].filter(Boolean).join(" · "))
        .child(this.dot(t, off ? null : i.state === "running" ? t.done : t.working))
        .child(div().flex_1().min_w(0).max_w(320).truncate().text_color(off ? t.muted : t.foreground).child(i.name))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(i.spot ? `${i.type} spot` : i.type))
        .child(div().min_w(30).flex_none().text_right().text_size(11).text_color(t.dim).child(off || i.state === "running" ? time : i.state));
    };
    const shown = all.filter((i) => i.state !== "stopped" || c.ec2 !== "hide");
    const stopped = count("stopped");
    return this.strip(t, c, {
      title: "EC2", key: "ec2", site: "AWS EC2", url: EC2_CONSOLE, picks: EC2.names.length > 1 ? EC2.names.map(pick) : [],
      toggles: [
        stopped && { key: "ec2", text: `${c.ec2 === "hide" ? "show" : "hide"} ${stopped} stopped`, tip: "Stopped instances, whose disks still cost money" },
        picked.length && { key: "cost", text: c.cost === "hide" ? "show cost" : "hide cost", tip: "What EC2 cost this month. AWS charges $0.01 a reading, one per account every 6 hours while shown",
          then: (cx) => this.readAws(c.awsOff, false, cx) },
      ],
      summary: [
        all.length ? `${count("running") || "none"} running` : null,
        read.length && !all.length ? (read.length < picked.length ? `none in ${read.map((p) => p.name).join(", ")}` : "no instances") : null,
        !picked.length ? "no profile picked" : picked.some((p) => !p.at && !p.error) ? "reading…" : null,
        read.length ? since(Math.min(...read.map((p) => p.at)), now) : null,
      ],
      rows: [
        ...picked.filter((p) => p.error).map(failed),
        ...(shown.length ? [v_flex().id("ec2-rows").max_h(EC2_ROWS_H).gap(4).overflow_y_scrollbar().children(shown.map(row))] : []),
        ...(c.cost === "show" ? this.cost(t, picked, now) : []),
      ],
    });
  }

  header(t, cards, n, c) {
    const total = powerCost();
    const parts = [`${cards.length} machines`, ...(total ? [`${dollars(total.cost)}/mo`] : [])];
    for (const k of ["working", "blocked", "error", ...(c.idle === "show" ? ["done", "idle"] : [])]) if (n[k]) parts.push(`${n[k]} ${k}`);
    return h_flex().h(this.docked ? 30 : 44).flex_none().px(this.docked ? 12 : 16).gap(10).items_center().border_b(1).border_color(t.border)
      .when(this.mode !== "pane", (el) => el.child(div().text_size(this.docked ? 12.5 : 14).font_semibold().child("Fleet")))
      .child(div().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(parts.join(" · ")))
      .child(div().flex_1())
      .when(this.width >= 600, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(`CPU every ${c.every} s`)))
      .child(this.button(t, "fleet-settings", "settings", "Settings", this.tune, (_e, cx) => { this.tune = !this.tune; if (this.tune) this.priceFields(); cx.notify(); }))
      .when(!this.docked, (el) => el.child(this.button(t, "fleet-close", "x", "Close", false, () => closeOverlay(props().overlay))));
  }

  spare(t, c, cap, idle) {
    const full = cap.busy >= 0.9 * cap.total;
    const free = Math.round(cap.freest.free);
    return h_flex().h(24).flex_none().px(this.docked ? 12 : 16).gap(6).items_center().border_b(1).border_color(t.border).text_size(11).text_color(t.dim)
      .child(div().flex_none().text_color(full ? t.blocked : t.foreground).child(`${cap.busy} of ${cap.total} CPUs busy`))
      .child(div().min_w(0).truncate().child(`· most free: ${cap.freest.name ?? this.here} (${free} CPU${free === 1 ? "" : "s"})`))
      .child(div().flex_1())
      .when(idle > 0, (el) => el.child(div().id("idle-toggle").flex_none().cursor_pointer().hover((s) => s.text_color(t.foreground))
        .tooltip("Agents that are idle or done, on every machine")
        .on_click(() => setShared("fleet.settings", { ...c, idle: c.idle === "hide" ? "show" : "hide" })).child(c.idle === "hide" ? `show ${idle} idle` : "hide idle")));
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
      }))
      .when(Boolean(this.zip), (el) => el.child(this.priceRow(t)))
      .child(h_flex().gap(8).items_center()
        .child(div().w(92).flex_none().text_size(11.5).text_color(t.dim).child("Mattermost"))
        .when(Boolean(MATTERMOST.me), (el) => el.child(div().text_size(11.5).child(`@${MATTERMOST.me}`)))
        .child(div().id("set-mattermost").px(7).h(20).flex().items_center().rounded(4).bg(t.raised).text_size(11.5).text_color(t.dim).cursor_pointer().hover((x) => x.text_color(t.foreground)).on_mouse_down("left", stop)
          .on_click((_e, cx) => { if (MATTERMOST.me) cx.spawn(async (cx) => { await signOut(); cx.notify(); }); else openSignIn(); }).child(MATTERMOST.me ? "Sign out" : "Sign in…")));
  }

  priceFields() {
    const field = (placeholder, value, apply) => {
      const input = InputState.new({ placeholder, value });
      for (const event of ["submit", "blur"]) input.on(event, (_e, cx) => apply(input.value().trim(), cx));
      return input;
    };
    this.priceNote = null;
    this.zip = field("ZIP", POWER.zip, (zip, cx) => {
      if (zip === POWER.zip || this.pricing) return;
      if (!/^\d{5}$/.test(zip)) { this.priceNote = "a ZIP code has 5 digits"; cx.notify(); return; }
      this.pricing = true;
      this.priceNote = "looking up the price…";
      cx.notify();
      cx.spawn(async (cx) => {
        this.priceNote = await priceAt(zip).catch((e) => String(e?.message ?? e));
        this.pricing = false;
        this.cents.set_value(cents(POWER.rate));
        cx.notify();
      });
    });
    this.cents = field("price", cents(POWER.rate), (text, cx) => {
      if (text === cents(POWER.rate)) return;
      const rate = text ? Number(text.replace(/¢$/, "")) / 100 : null;
      if (rate != null && !(rate > 0 && rate < 5)) { this.priceNote = "cents for a kWh, such as 32.5"; cx.notify(); return; }
      this.priceNote = null;
      cx.spawn(async (cx) => { await setPrice({ rate, plan: rate ? "your own price" : "" }); cx.notify(); });
    });
  }

  priceRow(t) {
    const box = (input, width) => Input.new(input).w(width).h(22).px(6).items_center().rounded(4).border_1().border_color(t.input).bg(t.raised).text_size(11.5).text_color(t.foreground);
    return h_flex().gap(8).items_center().on_mouse_down("left", stop)
      .child(div().w(92).flex_none().text_size(11.5).text_color(t.dim).child("Electricity"))
      .child(box(this.zip, 58)).child(box(this.cents, 50))
      .child(div().flex_none().text_size(11.5).text_color(t.dim).child("¢/kWh"))
      .child(div().id("price-plan").flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).tooltip("A ZIP code fills in its utility's average price for homes. Type over it with the price on your bill.").child(this.priceNote ?? POWER.plan));
  }

  // One in a wait has something running, whatever it reports.
  rests(a) { return resting(a) && !this.waits.agents.has(a.address); }

  shown(m, c) {
    return c.idle === "show" ? m.agents : m.agents.filter((a) => !this.rests(a));
  }

  card(t, m, c) {
    const key = m.name ?? "";
    const s = LAST.get(m.name);
    const up = m.state === "connected";
    const work = this.jobs(m.name);
    const foot = [];
    if (m.shells && c.idle === "show") foot.push(`${m.shells} shell${m.shells === 1 ? "" : "s"}`);
    if (work.length > JOBS_SHOWN) foot.push(`${work.length - JOBS_SHOWN} more jobs`);
    return v_flex().id(`card-${key}`).relative().gap(6).p(10).rounded(8).border_1().border_color(t.border).bg(t.background)
      .when(up && LOW.has(m.name), (el) => el.child(glow(t.blocked, 8, pulses(m.name))))
      .child(h_flex().gap(8).items_center()
        .child(div().size(8).rounded(4).flex_none().bg(up ? t.ansi2 : t.blocked))
        .child(div().font_semibold().truncate().child(m.name ?? this.here))
        .when(!up, (el) => el.child(div().text_size(11).text_color(t.blocked).child(m.state.replace("_", " "))))
        .child(div().flex_1())
        .child(this.readings(t, s)))
      .child(h_flex().h(METER_H).gap(10).items_end()
        .child(this.cores(t, s, key))
        .when((s?.gpus ?? []).length > 0, (el) => el.child(this.gpus(t, s, key)))
        .when(s?.mem != null, (el) => el.child(this.bar(t, `mem-${key}`, s.mem, t.ansi6, "Memory in use, red from 90%")))
        .when(s?.disk != null, (el) => el.child(this.bar(t, `disk-${key}`, s.disk.used, t.ansi3, diskTip(s.disk))))
        .child(div().flex_1())
        .child(this.history(t, m.name, key, c)))
      .child(h_flex().gap(8).items_center().text_size(11)
        .child(div().flex_1().min_w(0).text_color(s?.error ? t.blocked : t.dim).truncate().child(this.vitals(s, up, c)))
        .children(this.power(t, m, key))
        .when(s?.battery != null, (el) => el.child(this.battery(t, s.battery, key))))
      .when(this.top(s).length > 0, (el) => el.child(this.topChips(t, s, key)))
      .children(this.shown(m, c).map((a) => this.agentRow(t, a)))
      .children(m.programs.map((p) => this.programRow(t, p)))
      .children(work.slice(0, JOBS_SHOWN).map((j, i) => this.jobRow(t, j, `${key}-${i}`)))
      .when(foot.length > 0, (el) => el.child(div().text_size(11).text_color(t.dim).child(foot.join(" · "))));
  }

  vitals(s, up, c) {
    if (!s) return up ? "measuring…" : "not connected";
    if (s.error && !s.cores) return `CPU: ${s.error}`;
    const parts = [`${s.cpus} CPUs`];
    if (s.load != null) parts.push(`load ${s.load.toFixed(1)}`);
    if (s.disk) parts.push(diskFree(s.disk));
    const secs = Math.round((Date.now() - s.at) / 1000);
    if (secs > 2 * c.every) parts.push(secs < 60 ? `${secs} s ago` : `${age(s.at)} ago`);
    return parts.join(" · ");
  }

  // What a machine draws now, and what a month of its electricity costs at its average draw.
  power(t, m, key) {
    const p = powerCost(m.name), now = POWER.rate ? watts(m.name) : null;
    if (!p && now == null) return [];
    const over = !p ? "" : p.hours < 1 ? `${Math.max(1, Math.round(p.hours * 60))} min` : p.hours < 48 ? `${Math.round(p.hours)} hours` : `${Math.round(p.hours / 24)} days`;
    const tip = [`${now == null ? "" : `${Math.round(now)} W now, `}${measured(m.name) ? "as the machine measures it" : "estimated from its CPU use"}`, p && `${Math.round(p.watts)} W on average over ${over} watched`,
      `${(POWER.rate * 100).toFixed(1)}¢ per kWh${POWER.plan ? `, ${POWER.plan}` : ""}`].filter(Boolean).join("\n");
    return [h_flex().id(`power-${key}`).flex_none().gap(6).tooltip(tip)
      .when(now != null, (el) => el.child(div().text_color(WATTS).child(`${Math.round(now)} W`)))
      .when(Boolean(p), (el) => el.child(div().text_color(COST).child(`${dollars(p.cost)}/mo`)))];
  }

  battery(t, b, key) {
    const color = lowBattery(b) ? t.blocked : b.state === "charging" ? t.ansi2 : t.muted;
    const left = Math.round(b.left);
    return h_flex().id(`battery-${key}`).flex_none().gap(5).items_center().tooltip(`Battery: ${left}% left, ${b.state}. Red from 20% when not plugged in.`)
      .child(h_flex().flex_none().gap(1).items_center()
        .child(div().w(20).h(10).p(1).rounded(3).border_1().border_color(color)
          .child(div().h(6).w(Math.max(1, Math.round((left / 100) * 16))).rounded(1).bg(color)))
        .child(div().w(2).h(4).rounded(1).bg(color)))
      .child(div().font_semibold().text_color(lowBattery(b) ? t.blocked : t.foreground).child(pct(b.left)))
      .when(this.wide, (el) => el.child(div().text_color(t.dim).child(b.state)));
  }

  // Each program's share of the whole machine, so they add up to at most 100%.
  top(s) {
    return (s?.top ?? []).map((p) => ({ ...p, share: Math.round(p.cpu / (s.cpus || 1)) })).filter((p) => p.share >= 3);
  }

  topChips(t, s, key) {
    return h_flex().id(`top-${key}`).gap(4).overflow_hidden().tooltip("Programs using the most CPU, as a share of this machine")
      .children(this.top(s).map((p) => h_flex().flex_none().gap(4).px(6).h(18).items_center().rounded(4).bg(t.raised).text_size(11)
        .child(div().max_w(110).truncate().text_color(t.foreground).child(p.name))
        .when(p.count > 1, (el) => el.child(div().text_color(t.dim).child(`×${p.count}`)))
        .child(div().font_semibold().text_color(p.share >= 90 ? t.blocked : t.foreground).child(`${p.share}%`))));
  }

  jobs(name) { return jobs(LAST.get(name)?.units, this.waits.rest.get(name)); }

  // How long a wait has run, against its limit.
  progress(t, w) {
    const { share, text } = waitProgress(w);
    return h_flex().flex_none().gap(6).items_center()
      .when(share != null, (el) => el.child(div().w(36).h(4).rounded(2).overflow_hidden().bg(t.selected).child(div().h_full().w(Math.max(2, Math.round(share * 36))).rounded(2).bg(t.accent))))
      .child(h_flex().when(share != null, (el) => el.w(62)).justify_end().text_size(11).text_color(t.dim).child(text));
  }

  jobRow(t, j, id) {
    const wait = j.kind === "wait";
    const from = wait && j.from !== (j.on ?? j.from) ? ` from ${j.from ?? this.here}` : "";
    return h_flex().id(`j-${id}`).gap(6).px(4).h(20).items_center().rounded(4).tooltip(wait ? `${j.command}${from}` : `${j.id}.service: ${j.command}`)
      .child(div().w(12).flex_none().text_center().text_color(t.muted).child(wait ? "◷" : "▸"))
      .child(div().flex_none().max_w(wait ? 200 : 170).truncate().text_color(t.muted).child(wait ? `waiting for ${waitLabel(j)}` : j.id))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(wait ? `then ${brief(j.then)}` : brief(j.command)))
      .child(wait ? this.progress(t, j) : div().flex_none().text_size(11).text_color(t.dim).child(span(j.secs)));
  }

  // CPU, GPU and memory use, in the order of their bars below.
  readings(t, s) {
    const value = (v) => div().font_semibold().text_color(Math.round(v ?? 0) >= 90 ? t.blocked : t.foreground).child(pct(v));
    const item = (name, values) => h_flex().flex_none().gap(3).items_center()
      .child(div().text_size(10.5).text_color(t.dim).child(name)).children(values.map(value));
    const fits = (v) => this.wide || Math.round(v) >= 90; // a narrow card keeps its name; the bars show the rest
    return h_flex().flex_none().gap(7).items_center().text_size(12)
      .child(item("CPU", [s?.busy]))
      .when((s?.gpus ?? []).some((g) => fits(g.busy)), (el) => el.child(item("GPU", s.gpus.map((g) => g.busy))))
      .when(s?.mem != null, (el) => el.child(item("MEM", [s.mem])))
      .when(s?.disk != null && fits(s.disk.used), (el) => el.child(item("DISK", [s.disk.used])));
  }

  bar(t, id, value, color, tip) {
    return div().id(id).w(8).h(METER_H).flex().items_end().bg(t.raised).tooltip(tip)
      .child(div().w_full().h(Math.max(2, Math.round((value / 100) * METER_H))).bg(value >= 90 ? t.blocked : color));
  }

  cores(t, s, key) {
    return h_flex().id(`cores-${key}`).h(METER_H).gap(1).items_end()
      .tooltip("Each CPU's use, red from 90%; dimmer bars are efficiency cores").children((s?.cores ?? []).map((c) =>
      div().w(5).h(Math.max(2, Math.round((c.busy / 100) * METER_H)))
        .bg(c.busy >= 90 ? t.blocked : c.efficiency ? fade(t.accent) : t.accent)));
  }

  gpus(t, s, key) {
    return h_flex().h(METER_H).gap(2).items_end().children(s.gpus.map((g, i) => this.bar(t, `gpu-${key}-${i}`, g.busy, t.ansi5, gpuTip(g))));
  }

  // Narrows before the meters do, keeping its latest readings.
  history(t, name, key, c) {
    return h_flex().id(`history-${key}`).w(HISTORY_KEEP * 4).min_w(36).h(METER_H).gap(1).items_end().justify_end().overflow_hidden().bg(t.raised)
      .tooltip(`Total CPU use, last ${Math.round((HISTORY_KEEP * c.every) / 60)} minutes`).children((HISTORY.get(name) ?? []).map((b) =>
      div().w(3).flex_none().h(Math.max(1, Math.round(((b ?? 0) / 100) * METER_H))).bg((b ?? 0) >= 90 ? t.blocked : t.muted)));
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
    const all = this.waits.agents.get(a.address) ?? [];
    const tip = [[a.address, a.folder, a.app, tag, a.msg].filter(Boolean).join(" · "), ...all.map((w) => w.command)].join("\n");
    const waits = a.status === "blocked" || a.status === "error" ? [] : all; // what stopped it matters more
    return h_flex().id(`a-${a.address}`).gap(6).px(4).h(20).items_center().rounded(4).cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip(tip).on_click(() => this.go(a))
      .child(this.mark(t, a.status))
      .child(div().flex_none().max_w(150).truncate().child(a.label))
      .when(Boolean(tag), (el) => el.child(div().flex_none().max_w(90).truncate().px(4).rounded(3).bg(t.raised)
        .text_size(10.5).text_color(t.muted).child(tag)))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(a.msg || (waits.length ? `◷ ${waitLabel(waits[0])}` : "")))
      .child(waits.length ? this.progress(t, waits[0]) : div().flex_none().text_size(11).text_color(t.dim).child(age(a.since)));
  }

  programRow(t, p) {
    return h_flex().id(`p-${p.address}`).gap(6).px(4).h(20).items_center().rounded(4).cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip(`${p.address} · ${p.folder}`).on_click(() => this.go(p))
      .child(div().w(12).flex_none().text_center().text_color(t.muted).child("›"))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(p.label))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(p.folder));
  }
}
