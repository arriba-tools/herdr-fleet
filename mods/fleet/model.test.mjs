import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { machineOf, kind, row, fleet, counts, age, resting, cpuSample, columns, parseProbe, readBoost, settings, busyness, addPoint, chartBars, order, jobs, placeWaits, parseWait, unreadChannels, channelNotice, needsName, waitLabel, duration, waitProgress, capacity, alerts, lowBattery, noteBattery, wattsOf, utilityOf, addPower, monthlyCost, dayOf, dollars, brief, parseUsage, parseCredits, usageSummary, mergeLimits, lastDays, tokens, until, clock, weekday, parseInstances, parsePrice, priceKey, regionOf, runningCost, instanceRows, parseCost, costTotals, monthName, price, awsError, parseNotifications, notificationLink, groupNotifications, parseJira, jiraLoginError, jiraShown, jiraView, commentLines, visits, initials, threadsQuery, parseThreads, lastWords, agentNotices, bestAgent, fleetPoints, readView, stateOf, toggleView, unseen, see, averageGpus, gpuTip, gpuUse, diskFree, diskTip } from "./model.js";
import { base64 } from "./base64.js";

const shell = (address, fg = "zsh") => ({
  address, state: "live", status: null, program: { agent: false, shell: true, name: "zsh" },
  foreground: { name: fg, argv: [fg], cwd: "/home/n/src" }, cwd: "/home/n/src",
});
const claude = (address, status, extra = {}) => ({
  address, state: "live", status, program: { agent: true, shell: false, name: "Claude Code" },
  report: { msg: "dialog open" }, status_ms: 1000, cwd: "/home/n/repo", name: null, title: "Fix the build", ...extra,
});

test("machineOf reads the machine from a remote address", () => {
  assert.equal(machineOf("dh370-fedora/t21"), "dh370-fedora");
  assert.equal(machineOf("t21"), null);
});

test("kind tells agents, programs and idle shells apart", () => {
  assert.equal(kind(claude("t1", "working")), "agent");
  assert.equal(kind(shell("t2")), "shell");
  assert.equal(kind(shell("t3", "/opt/homebrew/bin/python3")), "program");
  assert.equal(kind(shell("t4", "PWSH.EXE")), "shell");
  assert.equal(kind(shell("t5", "-zsh")), "shell");
  assert.equal(kind({ address: "t6", state: "live", program: { agent: false, shell: false, name: "OWInstaller" } }), "program");
});

test("row names an agent by its name, then its title, then its folder", () => {
  assert.equal(row(claude("t1", "working", { name: "runner-1" })).label, "runner-1");
  assert.equal(row(claude("t1", "working")).label, "Fix the build");
  assert.equal(row(claude("t1", "working", { title: "  " })).label, "repo");
  assert.equal(row(shell("t3", "/usr/bin/python3")).label, "python3");
});

test("fleet groups live terminals by machine, most urgent agents first", () => {
  const list = [{ name: null, state: "connected" }, { name: "pi", state: "connected" }];
  const terms = [
    claude("t1", "idle"), claude("t2", "blocked"), claude("t3", "working"), shell("t4"),
    { ...claude("t5", "working"), state: "finished" },
    claude("pi/t1", "done"), shell("pi/t2", "make"), shell("gone/t1"),
  ];
  const [here, pi] = fleet(list, terms);
  assert.deepEqual(here.agents.map((a) => a.status), ["blocked", "working", "idle"]);
  assert.equal(here.shells, 1);
  assert.deepEqual(pi.agents.map((a) => a.address), ["pi/t1"]);
  assert.deepEqual(pi.programs.map((p) => p.label), ["make"]);
  assert.deepEqual(counts(here.agents), { blocked: 1, error: 0, working: 1, done: 0, idle: 1 });
});

test("resting agents are those that are idle or done", () => {
  assert.deepEqual(["idle", "done", "working", "blocked", "error"].map((status) => resting({ status })), [true, true, false, false, false]);
});

test("age counts minutes, hours and days", () => {
  const now = 10 * 86400 * 1000;
  assert.equal(age(null, now), "");
  assert.equal(age(now - 30 * 1000, now), "now");
  assert.equal(age(now - 5 * 60 * 1000, now), "5m");
  assert.equal(age(now - 3 * 3600 * 1000, now), "3h");
  assert.equal(age(now - 2 * 86400 * 1000, now), "2d");
});

test("cpuSample lists one value per CPU and keeps efficiency cores apart", () => {
  const s = cpuSample({
    cpu: { busy_percent: 50, cpus: 3 },
    cores: [{ cpus: [0], kind: "efficiency", busy_percent: [20] }, { cpus: [1, 2], kind: "performance", busy_percent: [70, 60] }],
    memory: { used_percent: 41.5 },
  }, 7);
  assert.deepEqual(s, {
    at: 7, busy: 50, cpus: 3, mem: 41.5, load: null,
    cores: [{ busy: 20, efficiency: true }, { busy: 70, efficiency: false }, { busy: 60, efficiency: false }],
  });
});

test("cpuSample keeps each GPU's use and memory, and adds nothing for an older wait-arriba", () => {
  const s = cpuSample({
    cpu: { busy_percent: 5, cpus: 1 }, cores: [], memory: { used_percent: 10 },
    gpus: [{ name: "Apple M5", busy_percent: 78.4, memory: null }, { name: "RTX 4070", busy_percent: 3, memory: { used: 6 * 2 ** 30, total: 12 * 2 ** 30 } }],
  }, 1);
  assert.deepEqual(s.gpus, [
    { name: "Apple M5", busy: 78.4, used: null, total: null },
    { name: "RTX 4070", busy: 3, used: 6 * 2 ** 30, total: 12 * 2 ** 30 },
  ]);
  assert.deepEqual(cpuSample({ gpus: [] }).gpus, []);
  assert.equal("gpus" in cpuSample({ cpu: { busy_percent: 5 } }), false);
  assert.equal(gpuTip(s.gpus[0]), "Apple M5 · 78% busy · shares the machine's memory");
  assert.equal(gpuTip(s.gpus[1]), "RTX 4070 · 3% busy · 6.0 GiB of 12 GiB");
});

test("columns puts each card in the shortest column", () => {
  const cols = columns([{ h: 5 }, { h: 1 }, { h: 1 }, { h: 1 }], 2, (c) => c.h);
  assert.deepEqual(cols.map((c) => c.map((x) => x.h)), [[5], [1, 1, 1]]);
});

test("parseProbe reads load, top programs, waits and units after the JSON", () => {
  const out = parseProbe([
    '{"cpu":{}}', "LOAD { 4.04 5.47 6.14 }", "TOP 424 9 python", "TOP 66 12 Google Chrome Helper",
    "WAIT -,40,30,1200    01:40:08 wait-arriba log --on desktop-pc --pattern rc [0-9]+ --timeout 23h D:/out/kf19.log",
    "WAIT - 1-02:00:00 /home/n/.local/bin/wait-arriba file run_309.rc --timeout 24h --interval 120s",
    "WAIT -,7       00:20 wait-arriba unit i1302b-selftest",
    "UNIT 19948 i1302-s6.service /usr/bin/bash /home/n/stage6.sh", "",
  ].join("\r\n"));
  assert.deepEqual(out.json, { cpu: {} });
  assert.equal(out.load, 4.04);
  assert.deepEqual(out.top, [{ cpu: 424, count: 9, name: "python" }, { cpu: 66, count: 12, name: "Google Chrome Helper" }]);
  assert.equal(out.waits[0].command, "wait-arriba log --on desktop-pc --pattern rc [0-9]+ --timeout 23h D:/out/kf19.log");
  assert.deepEqual(out.waits.map((w) => w.parents), [[40, 30, 1200], [], [7]]);
  assert.deepEqual(out.waits.map(({ command, parents, then, ...w }) => w), [
    { secs: 6008, check: "log", on: "desktop-pc", timeout: "23h", target: "kf19.log" },
    { secs: 93600, check: "file", on: null, timeout: "24h", target: "run_309.rc" },
    { secs: 20, check: "unit", on: null, timeout: null, target: "i1302b-selftest" },
  ]);
  assert.deepEqual(out.units, [{ secs: 19948, id: "i1302-s6", command: "/usr/bin/bash /home/n/stage6.sh" }]);
  assert.deepEqual(parseProbe('{"a":1}\nLOAD \n'), { json: { a: 1 }, load: null, top: [], waits: [], units: [] });
  assert.deepEqual(parseProbe('{"a":1}\n').load, null);
  const turbo = (...lines) => parseProbe(['{"a":1}', "LOAD ", ...lines].join("\r\n")).turbo;
  const windows = (ac) => ["    Possible Setting Index: 001", `    Current AC Power Setting Index: 0x0000000${ac}`, "    Current DC Power Setting Index: 0x00000002"];
  assert.deepEqual([turbo("TURBO 1"), turbo("TURBO 0"), turbo(...windows(2)), turbo(...windows(0)), turbo()], [true, false, true, false, undefined]);
  assert.deepEqual(parseProbe(['{"a":1}', "LOAD ", ...windows(0)].join("\n")).boost, { ac: 0, dc: 2 });
  assert.deepEqual([readBoost("Invalid Parameters"), readBoost(undefined)], [null, null]);
});

test("parseWait finds what is waited for wherever the options are", () => {
  const target = (args) => parseWait(`- 00:10 wait-arriba ${args}`).target;
  assert.deepEqual([
    "log --pattern 'D': '3.8'|Traceback|chain exit a/run6.log --existing --timeout 20m", "log --pattern to 1e-19 run7.out --timeout 9m30s --existing",
    "log --pattern zeros less poles --existing --timeout 120m logs/half.log", "log --existing --pattern row W .*x|Traceback s3/shift.log --timeout 110",
    "log /out/L5.log -p iteration 1 --timeout 595", "log -p done --timeout=5m run.log -- kill 42", "log --existing -p done run.log",
  ].map(target), ["run6.log", "run7.out", "half.log", "shift.log", "L5.log", "run.log", "run.log"]);
  assert.deepEqual(["mem --used-above 9GiB -- kill -9 42", "idle", "idle --"].map((args) => parseWait(`- 00:10 wait-arriba ${args}`).then), ["kill -9 42", null, null]);
  assert.deepEqual([target("proc --full case --timeout 360m"), target("mem --on pc --available-below 3GiB --timeout 6h"), target("idle --for 1m")], ["case", null, null]);
  assert.deepEqual(["log -p x a/run.log", "proc --full case", "mem --used-below 50%", "idle", "unit b.service"].map((args) => waitLabel(parseWait(`- 00:10 wait-arriba ${args}`))),
    ["run.log", "process case", "memory", "an idle machine", "b.service"]);
});

test("waitProgress says how far a wait is toward its limit", () => {
  assert.deepEqual(["90", "9m30s", "1.5h", "120m", "500ms", "x", null].map(duration), [90, 570, 5400, 7200, 0.5, null, null]);
  assert.deepEqual([waitProgress({ secs: 300, timeout: "20m" }), waitProgress({ secs: 3700, timeout: "7600" }), waitProgress({ secs: 99, timeout: "90" }), waitProgress({ secs: 60, timeout: null })],
    [{ share: 0.25, text: "5m of 20m" }, { share: 3700 / 7600, text: "1h of 2h" }, { share: 1, text: "1m of 1m" }, { share: null, text: "1m" }]);
});

test("placeWaits gives a wait to its agent, and one that runs a command to the machine it watches", () => {
  const agent = (address, status, ...pids) => ({ address, status, pids });
  const machines = [{ name: null, agents: [agent("t1", "working", 10), agent("t2", "blocked", 20)] }, { name: "pc", agents: [agent("pc/t1", "working", 10, 11)] }];
  const wait = (id, parents, extra) => ({ id, parents, secs: 60, timeout: "1h", on: null, ...extra });
  const { agents, rest } = placeWaits(machines, new Map([
    [null, { waits: [wait("a", [5, 10]), wait("b", [6, 10], { on: "pc", timeout: "5m" }), wait("c", [20]), wait("d", [99], { on: "pc", then: "kill 4" }), wait("e", [], { on: "elsewhere", then: "x" }), wait("left over", [1])] }],
    ["pc", { waits: [wait("f", [11, 1]), wait("g", [1], { then: "x" })] }], ["pi", {}],
  ]));
  const ids = (map) => Object.fromEntries([...map].map(([k, list]) => [k, list.map((w) => w.id)]));
  assert.deepEqual(ids(agents), { t1: ["b", "a"], t2: ["c"], "pc/t1": ["f"] });
  assert.deepEqual(ids(rest), { null: ["e"], pc: ["d", "g"] });
  assert.deepEqual(jobs([{ secs: 100, id: "run" }], rest.get("pc")).map((j) => [j.kind, j.id, j.from]), [["unit", "run", undefined], ["wait", "d", null], ["wait", "g", "pc"]]);
  assert.deepEqual(jobs(undefined, undefined), []);
});

test("capacity adds up busy CPUs and finds the machine with the most idle ones", () => {
  const cards = [{ name: null, state: "connected" }, { name: "pc", state: "connected" }, { name: "pi", state: "needs_login" }];
  const samples = new Map([[null, { busy: 50, cpus: 10 }], ["pc", { busy: 100, cpus: 20 }], ["pi", { busy: 0, cpus: 4 }]]);
  assert.deepEqual(capacity(cards, samples), { busy: 25, total: 30, freest: { name: null, free: 5 } });
  assert.equal(capacity([], samples), null);
});

test("alerts raise a dropped machine and a long-blocked agent once, and seeding raises none", () => {
  const seen = new Set();
  const now = 3_600_000;
  const machines = [{ name: "pc", state: "needs_login" }];
  const agents = [{ address: "pc/t1", status: "blocked", since: now - 11 * 60_000 }, { address: "t2", status: "blocked", since: now - 60_000 }];
  assert.deepEqual(alerts(machines, agents, new Set(), true, now), []);
  assert.deepEqual(alerts(machines, agents, seen, false, now).map((x) => x.machine?.name ?? x.agent.address), ["pc", "pc/t1"]);
  assert.deepEqual(alerts(machines, agents, seen, false, now), []);
  alerts([{ name: "pc", state: "connected" }], [], seen, false, now);
  assert.equal(alerts(machines, [], seen, false, now).length, 1);
});

test("settings keep known choices and fall back to defaults", () => {
  const dir = { listed: "asc", cpu: "desc", load: "desc", name: "asc" };
  assert.deepEqual(settings(null), { sort: "listed", cards: "slim", every: 10, idle: "hide", offline: "show", ec2: "show", cost: "hide", alerts: "on", awsOff: [], dir });
  assert.deepEqual(settings({ sort: "cpu", every: 7, offline: "hide", ec2: "hide", cost: "show", alerts: "off", awsOff: ["work", 3], dir: { cpu: "asc", name: "up" } }),
    { sort: "cpu", cards: "slim", every: 10, idle: "hide", offline: "hide", ec2: "hide", cost: "show", alerts: "off", awsOff: ["work"], dir: { ...dir, cpu: "asc" } });
});

test("addPoint averages into minutes and keeps an hour", () => {
  let h = [];
  for (const [at, cpu, gpu] of [[0, 10, null], [10000, 30, 6], [59000, 20, null], [69000, 50, 1]]) h = addPoint(h, at, { cpu, gpu, mem: 40 });
  assert.deepEqual(h, [{ at: 0, n: 3, cpu: 20, gpu: 6, mem: 40 }, { at: 60000, n: 1, cpu: 50, gpu: 1, mem: 40 }]);
  for (let i = 2; i < 100; i++) h = addPoint(h, i * 60000, { cpu: i, gpu: null, mem: 1 });
  assert.deepEqual([h.length, h[0].at], [60, 40 * 60000]);
});

test("chartBars puts each minute in its place, with the newest at the end", () => {
  const h = [{ at: 0, cpu: 5 }, { at: 180000, cpu: 0, gpu: 50 }, { at: 241000, cpu: 100 }];
  assert.deepEqual(chartBars(h, "cpu", 6), [null, 5, null, null, 0, 100]);
  assert.deepEqual([chartBars(h, "cpu", 2), chartBars(h, "gpu", 3), chartBars([], "cpu", 2)], [[0, 100], [null, 50, null], [null, null]]);
});

test("busyness averages the last three samples to 5% and gives load per CPU", () => {
  assert.deepEqual(busyness([0, 90, 96, 100], { load: 24.37, cpus: 20 }), { cpu: 95, load: 1.2 });
  assert.deepEqual(busyness([], { load: null, cpus: 8 }), { cpu: null, load: null });
});

test("order sorts either way, keeps unread last, and keeps the listed order for ties", () => {
  const cards = [{ name: null }, { name: "a" }, { name: "b" }, { name: "c" }];
  const cpu = { a: 50, b: 100, c: null, null: 50 };
  const by = (sort, dir) => order(cards, sort, dir, (m) => ({ cpu: cpu[m.name] }), (m) => m.name ?? "here").map((m) => m.name);
  assert.deepEqual(by("cpu", "desc"), ["b", null, "a", "c"]);
  assert.deepEqual(by("cpu", "asc"), [null, "a", "b", "c"]);
  assert.deepEqual(by("listed", "asc"), [null, "a", "b", "c"]);
  assert.deepEqual(by("listed", "desc"), ["c", "b", "a", null]);
  assert.deepEqual(by("name", "asc"), ["a", "b", "c", null]);
  assert.deepEqual(by("name", "desc"), [null, "c", "b", "a"]);
});

test("brief cuts paths in a command line to their last part", () => {
  assert.equal(brief("/usr/bin/bash /home/n/Source/run/chain.sh"), "bash chain.sh");
  assert.equal(brief("/usr/bin/python3 -I /home/n/upstop7.py --out=/tmp/x"), "python3 -I upstop7.py --out=/tmp/x");
});

test("base64 matches node's encoder", () => {
  for (const text of ["", "a", "ab", "abc", "import os\nprint('x')\n"]) assert.equal(base64(text), Buffer.from(text).toString("base64"));
});

test("parseUsage reads the probe's line and its limit fields", () => {
  const line = JSON.stringify({ today: "2026-12-22", days: { "2026-12-22": { m: [1, 2, 3, 4] } }, behind: 0,
    limits: [{ name: "claude-me", at: 5, fields: ["44", "8", "", "", "1798500000", "1797990000"] }] });
  const u = parseUsage(`noise\n${line}\n`);
  assert.equal(u.today, "2026-12-22");
  assert.deepEqual(u.limits[0], { name: "claude-me", at: 5, five: 44, seven: 8, extra: null, fable: null, sevenReset: 1798500000, fiveReset: 1797990000 });
  assert.equal(parseUsage("Traceback"), null);
});

test("usageSummary adds machines up and keeps each account's freshest limits", () => {
  const usage = new Map([
    [null, { days: { "2026-12-22": { a: [1, 10, 80, 9] }, "2026-12-20": { a: [0, 0, 50, 0] } }, limits: [{ name: "me", at: 1, five: 10 }] }],
    ["dh610", { days: { "2026-12-22": { a: [0, 5, 15, 0], b: [0, 0, 0, 0] } }, limits: [{ name: "me", at: 2, five: 30 }, { name: "them", at: 1, five: 5 }] }],
  ]);
  const s = usageSummary(usage, "2026-12-22");
  assert.deepEqual(s.accounts.map((a) => [a.name, a.five]), [["me", 30], ["them", 5]]);
  assert.equal(s.today, 120);
  assert.equal(s.out, 15);
  assert.equal(s.cached, 95 / 120);
  assert.deepEqual(s.week.map((d) => d.day), lastDays("2026-12-22", 7));
  assert.equal(s.weekTotal, 170);
  assert.deepEqual(lastDays("2026-03-02", 3), ["2026-02-28", "2026-03-01", "2026-03-02"]);
});

test("mergeLimits keeps the highest reading of each account's latest window", () => {
  const week = 1798570800;
  const idle = { name: "me2", at: 9, seven: 65, sevenReset: week, five: 4, fiveReset: 1798300000, extra: 1 };
  const busy = { name: "me2", at: 5, seven: 99, sevenReset: week, five: 80, fiveReset: 1798282000, extra: 2 };
  assert.deepEqual(mergeLimits(idle, busy), { name: "me2", at: 9, seven: 99, sevenReset: week, five: 4, fiveReset: 1798300000, extra: 1 });
  const lastWeek = { name: "me2", at: 20, seven: 100, sevenReset: week - 7 * 86400 };
  assert.equal(mergeLimits(lastWeek, busy).seven, 99);
  assert.equal(mergeLimits({ name: "me", at: 1, seven: 50 }, { name: "me", at: 2, seven: 40 }).seven, 40);
});

test("cpuSample keeps the home folder's disk", () => {
  const s = cpuSample({ cpu: { busy_percent: 5, cpus: 2 }, disk: { path: ".", total: 1000 * 2 ** 30, available: 36 * 2 ** 30, available_percent: 3.6 } });
  assert.equal(s.disk.used, 96.4);
  assert.equal(diskFree(s.disk), "36 GiB free");
  assert.equal(diskTip(s.disk), "Home folder's disk: 36 GiB free of 1000 GiB, red from 90% used");
  assert.equal(cpuSample({ cpu: { busy_percent: 5, cpus: 2 } }).disk, undefined);
});

test("cpuSample keeps a laptop's battery, and says when it runs low", () => {
  const battery = (percent, charging, plugged_in) => cpuSample({ cpu: { busy_percent: 5, cpus: 2 }, battery: { percent, charging, plugged_in } }).battery;
  assert.deepEqual([battery(15, true, true), battery(100, false, true), battery(63.4, false, false)],
    [{ left: 15, state: "charging" }, { left: 100, state: "plugged in" }, { left: 63.4, state: "on battery" }]);
  assert.deepEqual([battery(15, true, true), battery(20.4, false, false), battery(21, false, false), battery(5, false, true)].map(lowBattery), [false, true, false, false]);
  assert.equal("battery" in cpuSample({ cpu: { busy_percent: 5 }, battery: null }), false);
  const low = new Map();
  for (const [now, ...b] of [[1, 30, false, false], [2, 19, false, false], [3, 12, false, false]]) noteBattery(low, "m3", battery(...b), now);
  assert.deepEqual([...low], [["m3", 2]], "since it first ran low");
  noteBattery(low, "m3", battery(12, true, true), 4);
  noteBattery(low, "pc", undefined, 4);
  assert.equal(low.size, 0);
});

test("parseCredits takes the account's balance, else the key's own limit", () => {
  const key = { data: { usage_monthly: 50.5, usage_daily: 0, limit: null, limit_remaining: null } };
  assert.deepEqual(parseCredits({ data: { total_credits: 100, total_usage: 74.5 } }, key), { left: 25.5, total: 100, month: 50.5, day: 0 });
  assert.deepEqual(parseCredits(null, { data: { limit: 20, limit_remaining: 5, usage_monthly: 15 } }), { left: 5, total: 20, month: 15, day: null });
  assert.deepEqual(parseCredits({ error: {} }, key), { left: null, total: null, month: 50.5, day: 0 });
  assert.equal(parseCredits(null, null), null);
});

test("wattsOf measures, else estimates from CPU use", () => {
  assert.deepEqual([true, false, undefined].map((turbo) => wattsOf({ busy: 100, turbo }, [50, 280, 125])), [280, 125, 280]);
  assert.equal(wattsOf({ busy: 100, turbo: false }, [50, 280]), 280);
  assert.equal(Math.round(wattsOf({ busy: 100, cpuWatts: 170, gpus: [{ watts: 10 }, {}] }, [60, 280])), 240, "its processor, graphics card and the rest");
  assert.equal(wattsOf({ busy: 100, cpuWatts: 170 }, undefined), null);
  assert.deepEqual([cpuSample({ cpu: { busy_percent: 9, watts: 31.5 } }).cpuWatts, "cpuWatts" in cpuSample({ cpu: { busy_percent: 9, watts: null } })], [31.5, false]);
  assert.deepEqual([wattsOf({ watts: 50, busy: 90 }, [1, 2]), wattsOf({ busy: 25 }, [20, 100]), wattsOf({ busy: 140, gpus: [{ watts: 10 }, {}] }, [20, 100]), wattsOf({ busy: 25 }, undefined), wattsOf({}, [20, 100])].map((w) => w && Math.round(w * 10) / 10), [55, 40, 111, null, null]);
});

test("utilityOf prefers a utility's own full service", () => {
  const row = (name, service, ownership, home) => `10001,1,${name},NY,${service},${ownership},0.2,0.1,${home}`;
  assert.deepEqual(utilityOf([row('"Power, Light Co"', "Delivery", "Investor Owned", 0.24), row("Cheap Energy", "Bundled", "Retail Power Marketer", 0.1), row('"Power, Light Co"', "Bundled", "Investor Owned", 0.356616)].join("\n")), { name: "Power, Light Co", rate: 0.3566 });
  assert.deepEqual(utilityOf(row("Cheap Energy", "Bundled", "Retail Power Marketer", 0.1738)), { name: "Cheap Energy", rate: 0.1738 });
  assert.deepEqual([utilityOf(""), utilityOf(undefined), utilityOf(row("X", "Bundled", "Municipal", 0))], [null, null, null]);
});

test("cpuSample keeps the watts that a machine and its GPUs report", () => {
  const sample = (power, watts) => cpuSample({ cpu: { busy_percent: 5, cpus: 2 }, power, gpus: [{ name: "RTX", busy_percent: 1, memory: null, watts }] });
  assert.equal(sample({ watts: 65.9 }, null).watts, 65.9);
  assert.equal(sample(null, 7.5).gpus[0].watts, 7.5);
  for (const none of [sample(null, null), sample(undefined, undefined)]) assert.deepEqual(["watts" in none, "watts" in none.gpus[0]], [false, false]);
});

test("monthlyCost takes the average draw, with time away as none", () => {
  let log = addPower(null, "2026-12-30", 3600, [["pc", 100], ["pi", 4], ["off", null]]);
  log = addPower(log, "2026-12-31", 3600, [["pc", 50]]);
  assert.deepEqual(log["2026-12-30"], { secs: 3600, wh: { pc: 100, pi: 4 } });
  const pc = monthlyCost(log, "pc", 0.4);
  assert.deepEqual([pc.watts, pc.hours, Math.round(pc.cost * 100) / 100], [75, 2, 21.9]);
  assert.deepEqual([monthlyCost(log, "pi", 0.4).watts, monthlyCost(log, null, 0.4).watts, monthlyCost(log, "off", 0.4), monthlyCost({}, "pc", 0.4)], [2, 77, null, null]);
  const long = Array.from({ length: 35 }, (_, i) => dayOf(Date.UTC(2026, 0, 1 + i, 20))).reduce((l, day) => addPower(l, day, 1, []), null);
  assert.equal(Object.keys(long).length, 30);
  assert.deepEqual([dollars(2.718), dollars(21.9)], ["$2.72", "$22"]);
});

test("tokens shortens counts", () => {
  assert.deepEqual([999, 12_400, 3_300_000, 45_000_000, 1_673_000_000, 13_600_000_000].map(tokens), ["999", "12k", "3.3M", "45M", "1.7B", "14B"]);
});

test("until and clock say when a window resets", () => {
  assert.deepEqual([30, 41 * 60, 2 * 3600 + 5 * 60, 4 * 86400 + 6 * 3600 + 59 * 60, -5].map(until), ["0m", "41m", "2h05m", "4d6h", "0m"]);
  const now = new Date(2026, 11, 22, 14, 0).getTime();
  assert.equal(clock(new Date(2026, 11, 22, 16, 12).getTime(), now), "4:12 PM");
  assert.equal(clock(new Date(2026, 11, 25, 0, 5).getTime(), now), "Fri 12:05 AM");
  assert.equal(weekday("2026-12-22"), "Tue 12/22");
});

test("parseInstances dates a stopped instance from its reason and names an untagged one by id", () => {
  const list = parseInstances(JSON.stringify([
    { id: "i-1", type: "c7i.4xlarge", state: "running", since: "2026-12-28T10:00:00+00:00", reason: "", zone: "us-east-1a", life: "spot", name: "bench" },
    { id: "i-2", type: "t3.micro", state: "stopped", since: "2026-11-01T10:00:00+00:00", reason: "User initiated (2026-12-20 08:30:00 GMT)", zone: "us-east-1b", life: null, name: null },
    { id: "i-3", type: "t3.micro", state: "stopped", since: "2026-11-01T10:00:00+00:00", reason: "", zone: "us-east-1b", life: null, name: "old" },
  ]), "work");
  assert.deepEqual(list.map((i) => [i.name, i.state, i.spot, i.since]), [
    ["bench", "running", true, Date.UTC(2026, 11, 28, 10)], ["i-2", "stopped", false, Date.UTC(2026, 11, 20, 8, 30)], ["old", "stopped", false, null],
  ]);
  assert.deepEqual(parseInstances("[]", "work"), []);
  assert.equal(parseInstances("aws: [ERROR]: no", "work"), null);
});

test("parsePrice finds the hourly price, and runningCost applies it since the launch", () => {
  const entry = (unit, usd) => JSON.stringify({ terms: { OnDemand: { a: { priceDimensions: { b: { unit, pricePerUnit: { USD: usd } } } } } } });
  assert.equal(parsePrice(JSON.stringify([entry("Hrs", "0.0000000000"), entry("Quantity", "9"), entry("Hrs", "0.1595200000")])), 0.15952);
  assert.deepEqual(["[]", "null", "aws: no", undefined].map(parsePrice), [null, null, null, null]);
  const i = { state: "running", since: 1, type: "c8g.xlarge", zone: "us-east-1d", op: "RunInstances", tenancy: "default", spot: false };
  assert.equal(runningCost(i, 0.16, 1 + 90 * 60000), 0.24);
  assert.equal(runningCost(i, 0.6, 5000), 0.01, "a minute at least");
  assert.deepEqual([runningCost({ ...i, state: "stopped" }, 1, 1e9), runningCost(i, null, 1e9)], [null, null]);
  assert.equal(priceKey(i), priceKey({ ...i, zone: "us-east-1a" }));
  assert.notEqual(priceKey({ ...i, spot: true }), priceKey({ ...i, spot: true, zone: "us-east-1a" }));
  assert.deepEqual([regionOf("us-gov-west-1b"), regionOf(null)], ["us-gov-west-1", ""]);
});

test("instanceRows lists each instance once, stopped ones last", () => {
  const i = (id, name, state) => ({ id, name, state });
  const rows = instanceRows([{ list: [i("i-1", "b10", "running"), i("i-2", "a", "stopped")] }, { list: [i("i-1", "b10", "running"), i("i-3", "b2", "pending")] }]);
  assert.deepEqual(rows.map((r) => r.name), ["b2", "b10", "a"]);
});

test("parseCost splits each month into compute, storage and the rest", () => {
  const group = (type, usd, quantity) => ({ Keys: ["EC2 - Other", type], Metrics: { UnblendedCost: { Amount: String(usd) }, UsageQuantity: { Amount: String(quantity) } } });
  const months = parseCost(JSON.stringify({ ResultsByTime: [
    { TimePeriod: { Start: "2026-11-01" }, Groups: [] },
    { TimePeriod: { Start: "2026-12-01" }, Groups: [group("BoxUsage:c7i.4xlarge", 1.5, 2), group("USW2-SpotUsage:t3.micro", 0.25, 10), group("EBS:VolumeUsage.gp3", 0.5, 6), group("DataTransfer-Out-Bytes", 0.125, 1)] },
  ] }));
  assert.deepEqual(months, [
    { month: "2026-11", compute: 0, hours: 0, storage: 0, other: 0 },
    { month: "2026-12", compute: 175, hours: 12, storage: 50, other: 12.5 },
  ]);
  assert.equal(parseCost("aws: [ERROR]: no"), null);
});

test("costTotals counts an account once, however many profiles use it", () => {
  const month = (name, compute) => ({ month: name, compute, hours: 1, storage: 10, other: 1 });
  const saved = {
    profiles: { a: { account: "1" }, b: { account: "1" }, c: { account: "2" }, d: { account: "3" }, e: { account: "3" } },
    accounts: {
      1: { at: 20, read: 5, error: "Throttled", months: [month("2026-11", 100), month("2026-12", 200)] },
      2: { at: 9, read: 9, error: null, months: [month("2026-12", 50)] },
      3: { at: 9, error: "AccessDenied" },
    },
  };
  const all = costTotals(saved, ["a", "b", "c", "d", "e", "never-read"]);
  assert.deepEqual([all.now.month, all.now.total, all.now.hours, all.before.month, all.before.total, all.at], ["2026-12", 272, 2, "2026-11", 111, 5]);
  assert.deepEqual(all.errors.map((e) => [e.name, e.error]), [["a", "Throttled"], ["d", "AccessDenied"]]);
  assert.deepEqual([costTotals(saved, ["c"]).now.total, costTotals(saved, ["c"]).before], [61, null]);
  assert.equal(costTotals(saved, ["d"]).now, null);
  assert.deepEqual([monthName("2026-12"), price(0), price(1234.5), price(123456)], ["December", "$0.00", "$12.35", "$1,235"]);
});

test("awsError gives the login command when signed out, otherwise the short reason", () => {
  assert.deepEqual(awsError("\naws: [ERROR]: Your session has expired. Please reauthenticate using 'aws login'.\n", "work"), { error: "signed out", fix: "aws login --profile work" });
  assert.deepEqual(awsError("Error loading SSO Token: run aws sso login", "work"), { error: "signed out", fix: "aws sso login --profile work" });
  assert.deepEqual(awsError("\naws: [ERROR]: An error occurred (UnauthorizedOperation) when calling the DescribeInstances operation: no", "work"), { error: "UnauthorizedOperation", fix: null });
  assert.deepEqual(awsError("aws: [ERROR]: You must specify a region.", "work"), { error: "You must specify a region.", fix: null });
});

test("parseNotifications reads gh's list, newest first, with each page's link", () => {
  const sample = [
    { id: 1, reason: "subscribed", updated_at: "2026-12-20T16:17:35Z", repository: { full_name: "o/r" }, subject: { type: "Release", title: "v1", url: "https://api.github.com/repos/o/r/releases/9" } },
    { id: 2, reason: "review_requested", updated_at: "2026-12-23T02:14:18Z", repository: { full_name: "o/r" }, subject: { type: "PullRequest", title: "Fix", url: "https://api.github.com/repos/o/r/pulls/12" } },
    { id: 3, reason: "ci_activity", updated_at: "2026-12-22T02:14:18Z", repository: { full_name: "o/r" }, subject: { type: "CheckSuite", title: "CI failed", url: null } },
    { id: 4, reason: "new_thing", updated_at: "2026-12-21T02:14:18Z", repository: { full_name: "o/r" }, subject: { type: "Issue", title: "Bug", url: "https://api.github.com/repos/o/r/issues/7" } },
    { id: 5, unread: false, reason: "mention", updated_at: "2026-12-23T03:00:00Z", repository: { full_name: "o/r" }, subject: { type: "Issue", title: "Read", url: null } },
  ];
  const list = parseNotifications(JSON.stringify(sample));
  assert.deepEqual(list.map((n) => [n.id, n.reason, n.link]), [
    ["2", "review requested", "https://github.com/o/r/pull/12"],
    ["3", "CI", "https://github.com/o/r/actions"],
    ["4", "new thing", "https://github.com/o/r/issues/7"],
    ["1", "watching", "https://github.com/o/r/releases"],
  ]);
  assert.deepEqual(list.map((n) => n.number), ["12", null, "7", null]);
  assert.equal(notificationLink({ repo: "o/r", type: "Commit", url: "https://api.github.com/repos/o/r/commits/abc" }), "https://github.com/o/r/commit/abc");
  assert.equal(parseNotifications("gh: not logged in"), null);
  const one = (id, unread) => ({ ...sample[0], id, unread });
  const ids = (keep) => parseNotifications(JSON.stringify([one("1", true), one("2", false)]), keep).map((n) => n.id);
  assert.deepEqual([ids(), ids((n) => n.unread === false)], [["1"], ["2"]]);
});

test("parseThreads gives each thread's state and what others did since you read it", () => {
  const who = (login, type = "User") => ({ login, __typename: type });
  const comment = (login, at, text, type) => ({ author: who(login, type), createdAt: at, bodyText: text });
  const pull = (extra) => ({ __typename: "PullRequest", state: "OPEN", isDraft: false, author: who("ann"), createdAt: "2026-12-01T00:00:00Z", bodyText: "Why\n\nHow", mergedAt: null, mergedBy: null, reviewDecision: "REVIEW_REQUIRED", additions: 3, deletions: 1,
    comments: { nodes: [] }, reviews: { nodes: [] }, commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] }, ...extra });
  const items = [1, 2, 3, 4, 5].map((i) => ({ repo: "o/r", number: String(i), seen: Date.parse("2026-12-10T00:00:00Z") }));
  assert.match(threadsQuery(items), /n4:repository\(owner:"o",name:"r"\)\{viewerPermission viewerDefaultMergeMethod issueOrPullRequest\(number:5\)/);
  const old = "2026-12-05T00:00:00Z", fresh = "2026-12-11T00:00:00Z";
  const [a, b, c, d, e] = parseThreads(JSON.stringify({ data: { viewer: { login: "me" },
    n0: { issueOrPullRequest: pull({ comments: { nodes: [comment("bob", old, "old"), comment("me", fresh, "mine"), comment("bob", fresh, "one\ntwo")] }, reviews: { nodes: [{ author: who("cat"), submittedAt: "2026-12-12T00:00:00Z", state: "APPROVED", bodyText: "", comments: { nodes: [{ bodyText: "nit" }] } }] } }) },
    n1: { issueOrPullRequest: pull({ state: "MERGED", mergedAt: old, mergedBy: who("ann"), comments: { nodes: [comment("ci", "2026-12-06T00:00:00Z", "report", "Bot")] } }) },
    n2: { issueOrPullRequest: pull({ isDraft: true, comments: { nodes: [comment("ci", old, "report", "Bot")] } }) },
    n3: { issueOrPullRequest: { __typename: "Issue", state: "CLOSED", author: who("me"), createdAt: old, bodyText: "x", comments: { nodes: [comment("ci", fresh, "1\n2\n3\n4\n5", "Bot")] } } }, n4: null } }), items);
  assert.deepEqual([a.status, a.facts, a.detail], [{ name: "Open", state: "open" }, { added: 3, removed: 1, checks: "failed", review: "review required" }, "cat: nit"]);
  assert.deepEqual(a.updates.map((u) => [u.by, u.kind, u.lines]), [["cat", "approved it", ["nit"]], ["bob", "commented", ["one", "two"]]]);
  assert.deepEqual([b.status.name, b.facts.review, b.detail, b.updates.map((u) => [u.by, u.kind])], ["Merged", null, "", [["ann", "merged it"]]]);
  assert.deepEqual([c.status.name, c.updates.map((u) => [u.by, u.kind, u.lines])], ["Draft", [["ann", "opened it", ["Why", "How"]]]]);
  assert.deepEqual([d.status, d.facts, d.updates[0].lines], [{ name: "Closed", state: "merged" }, null, ["1", "2", "3", "4", "…"]]);
  assert.deepEqual(e, {});
  const linked = (extra) => parseThreads(JSON.stringify({ data: { viewer: { login: "me" }, n0: { issueOrPullRequest: pull(extra) } } }), items.slice(0, 1))[0].link;
  const said = (login, at, text, url) => ({ ...comment(login, at, text), url });
  const reviewed = (bodyText, ...urls) => ({ reviews: { nodes: [{ author: who("cat"), submittedAt: "2026-12-12T00:00:00Z", state: "COMMENTED", bodyText, url: "#review", comments: { nodes: urls.map((url) => ({ bodyText: "nit", url })) } }] } });
  assert.equal(linked({ comments: { nodes: [said("bob", old, "old", "#1"), said("bob", fresh, "new", "#2"), said("me", "2026-12-13T00:00:00Z", "mine", "#3")] } }), "#2", "the newest that isn't yours");
  assert.deepEqual([linked(reviewed("Looks good", "#a")), linked(reviewed("", "#a", "#b")), linked(reviewed(""))], ["#review", "#a", "#review"]);
  assert.equal(linked({ comments: { nodes: [said("bob", old, "old", "#1")] } }), undefined, "nothing new to go to");
  assert.equal(parseThreads("gh: no", items), null);
  const read = (permission, extra) => parseThreads(JSON.stringify({ data: { viewer: { login: "me" }, n0: { viewerPermission: permission, viewerDefaultMergeMethod: "SQUASH", issueOrPullRequest: pull({ headRefOid: "abc", viewerDidAuthor: false, viewerLatestReview: null, viewerLatestReviewRequest: null, ...extra }) } } }), items.slice(0, 1))[0];
  const approve = (...args) => read(...args).approve;
  const review = (state, oid) => ({ viewerLatestReview: { state, commit: { oid } } });
  assert.deepEqual([approve("WRITE"), approve("READ", { viewerLatestReviewRequest: { id: "x" } }), approve("ADMIN", review("COMMENTED", "abc")), approve("ADMIN", review("APPROVED", "old"))], ["abc", "abc", "abc", "abc"]);
  assert.deepEqual([approve("READ"), approve("ADMIN", { viewerDidAuthor: true }), approve("ADMIN", { isDraft: true }), approve("ADMIN", { state: "MERGED" }), approve("ADMIN", review("APPROVED", "abc")), d.approve], [null, null, null, null, null, null]);
  const merge = (permission, mergeStateStatus, extra) => read(permission, { mergeStateStatus, baseRefName: "main", ...extra }).merge;
  assert.deepEqual([merge("WRITE", "CLEAN"), merge("ADMIN", "HAS_HOOKS", { viewerDidAuthor: true })], Array(2).fill({ head: "abc", method: "squash", base: "main" }));
  assert.deepEqual([merge("READ", "CLEAN"), merge("ADMIN", "BLOCKED"), merge("ADMIN", "UNSTABLE"), merge("ADMIN", "CLEAN", { state: "MERGED" }), merge("ADMIN", "CLEAN", { isDraft: true }), d.merge], Array(6).fill(null));
  const both = (permission, mergeStateStatus, state, extra) => read(permission, { mergeStateStatus, baseRefName: "main", reviewDecision: "REVIEW_REQUIRED", commits: { nodes: [{ commit: { statusCheckRollup: state && { state } } }] }, ...extra }).both;
  assert.deepEqual([both("WRITE", "BLOCKED", "SUCCESS"), both("ADMIN", "BLOCKED", null), both("ADMIN", "CLEAN", "SUCCESS", { reviewDecision: null })], Array(3).fill({ head: "abc", method: "squash", base: "main" }));
  assert.deepEqual([both("READ", "BLOCKED", "SUCCESS", { viewerLatestReviewRequest: { id: "x" } }), both("ADMIN", "BLOCKED", "FAILURE"), both("ADMIN", "BLOCKED", "PENDING"), both("ADMIN", "DIRTY", "SUCCESS"), both("ADMIN", "BLOCKED", "SUCCESS", { reviewDecision: "CHANGES_REQUESTED" }),
    both("ADMIN", "BLOCKED", "SUCCESS", { viewerDidAuthor: true }), both("ADMIN", "CLEAN", "SUCCESS", review("APPROVED", "abc"))], Array(7).fill(null));
  const more = (permission, extra) => read(permission, { commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] }, ...extra }).more;
  const from = (login) => ({ nodes: [{ ...comment(login, old, "x"), bodyText: "x" }] });
  assert.deepEqual([more("WRITE", { author: who("dependabot", "Bot"), early: from("coderabbitai") }), more("READ", { author: who("dependabot", "Bot"), comments: from("coderabbitai") }), more("WRITE"), more("WRITE", { state: "MERGED", early: from("coderabbitai") })], [["rabbit", "rebase", "rerun", "look"], ["rabbit", "look"], ["rerun", "look"], []]);
  assert.deepEqual([d.more, read("WRITE", { headRefOid: "abc" }).head], [[], "abc"]);
  assert.deepEqual([read("ADMIN", { mergeStateStatus: "UNKNOWN" }).unsure, read("ADMIN", { mergeStateStatus: "CLEAN" }).unsure], [true, false]);
});

test("jiraLoginError tells a missing login from a network that is down", () => {
  const said = (error) => jiraLoginError(JSON.stringify({ loggedIn: false, error }), "");
  assert.deepEqual([said("Not logged in. Run `jira-arriba auth login`"), said("x rejected the login: Jira API 401 on GET myself: no")].map((e) => [e.text, e.brief]), Array(2).fill(["signed out; run jira-arriba auth login", false]));
  assert.deepEqual([said("x rejected the login: GET myself failed: error sending request"), said("x rejected the login: Jira API 503 on GET myself: busy"), jiraLoginError("", "")].map((e) => [e.text, e.brief]), Array(3).fill(["can't reach Jira", true]));
  assert.equal(said("acli could not refresh its token.").text, "can't renew the Jira login");
  assert.equal(jiraLoginError("", "boom").why, "boom");
});

test("unreadChannels leaves out read, muted and archived channels", () => {
  const channel = (id, total, extra) => ({ id, type: "O", name: id, display_name: id, team_id: "team", total_msg_count: total, last_post_at: total, delete_at: 0, ...extra });
  const member = (id, msgs, extra) => ({ channel_id: id, msg_count: msgs, mention_count: 0, last_viewed_at: 1, notify_props: { mark_unread: "all" }, ...extra });
  const list = unreadChannels([channel("a", 5), channel("b", 9), channel("read", 7), channel("muted", 8), channel("old", 6, { delete_at: 3 }), channel("left", 4), channel("dm", 2, { type: "D" })],
    [member("a", 3), member("b", 8), member("read", 7), member("muted", 0, { mention_count: 4, notify_props: { mark_unread: "mention" } }), member("old", 0), member("dm", 2, { mention_count: 1 })]);
  assert.deepEqual(list.map((c) => [c.id, c.count, c.mentions]), [["b", 1, 0], ["a", 2, 0], ["dm", 0, 1]]);
});

test("channelNotice quotes the newest message, or the newest that mentions you", () => {
  const me = { id: "me", username: "nat", first_name: "Nat", notify_props: { channel: "true", first_name: "false", mention_keys: "nat,zebra" } };
  const at = { url: "https://chat.example.org", me, teams: [{ id: "t1", name: "one" }, { id: "t2", name: "two" }], names: new Map([["u1", "ann"], ["u2", "bob"]]) };
  const channel = (extra) => ({ id: "c", type: "O", name: "dev", label: "Development", team: "t2", at: 30, mentions: 0, ...extra });
  const post = (id, user_id, create_at, message, extra) => ({ id, user_id, create_at, message, type: "", props: {}, ...extra });
  const posts = [post("p1", "u1", 10, "hi @nat, see [the page](http://x)\n\nand more"), post("p3", "u2", 30, "later"), post("p2", "u1", 20, "signature"), post("p4", "u1", 40, "ann joined", { type: "system_join_channel" })];
  const plain = channelNotice(channel(), posts, at);
  assert.deepEqual([plain.repo, plain.title, plain.reason, plain.loud, plain.link], ["~Development", "bob: later", "3 new", false, "https://chat.example.org/two/pl/p3"]);
  assert.deepEqual(plain.updates.map((u) => [u.by, u.at, u.lines]), [["bob", 30, ["later"]], ["ann", 20, ["signature"]], ["ann", 10, ["hi @nat, see the page", "and more"]]]);
  const mentioned = channelNotice(channel({ mentions: 1 }), posts, at);
  assert.deepEqual([mentioned.title, mentioned.reason, mentioned.loud, mentioned.link.slice(-2)], ["ann: hi @nat, see the page", "mentioned", true, "p1"]);
  const found = (message) => channelNotice(channel({ mentions: 1 }), [post("x", "u1", 1, message), post("y", "u1", 2, "newest")], at).title;
  assert.deepEqual(["ZEBRA!", "@all hands", "zebras", "@natalie"].map(found), ["ann: ZEBRA!", "ann: @all hands", "ann: newest", "ann: newest"]);
  const direct = channelNotice(channel({ type: "D", name: "me__u1", team: "" }), [post("d", "u1", 5, "", { file_ids: ["f"] })], at);
  assert.deepEqual([direct.repo, direct.title, direct.reason, direct.loud, direct.link], ["@ann", "sent a file", "direct message", true, "https://chat.example.org/one/pl/d"]);
  const hook = channelNotice(channel(), [post("h", "u9", 5, "", { props: { override_username: "ci", attachments: [{ title: "Build", text: "failed" }] } })], at);
  assert.deepEqual([hook.title, hook.updates[0].lines], ["ci: Build", ["Build", "failed"]]);
  assert.equal(channelNotice(channel(), [posts[3]], at), null);
  assert.deepEqual(needsName(channel({ type: "D", name: "me__u1" }), [post("d", "u2", 5, "x")], me), ["u2", "u1"]);
  assert.deepEqual(groupNotifications([plain, mentioned]).map((g) => g.brief), ["1 needs you", "1 unread"]);
});

test("lastWords takes the last message, or the question of an open dialog", () => {
  const rule = "─".repeat(40);
  const text = ["⏺ Old message", "", "⏺ Bash(ls)", "  ⎿  a", "", "⏺ It is out, and the fix", "  version is correct.", "", "  - one that", "    wraps", "  - two", "  ┌──┐", "  │ x│", "  1. first", "", "  Want me to close it?", "", "✻ Crunched for 13s", "", rule, "❯ ", rule, "    me | repo"];
  const words = ["It is out, and the fix version is correct.", "• one that wraps", "• two", "1. first", "Want me to close it?"];
  assert.deepEqual(lastWords(text.join("\n")), words);
  assert.deepEqual(lastWords(text.join("\n"), true), words, "no dialog open");
  assert.deepEqual(lastWords(["⏺ Done", "⏺ Background command \"x\" completed", rule].join("\n")), ["Done"]);
  assert.deepEqual(lastWords(["⏺ Bash(rm x)", rule, " Bash command", "", "   rm x", " Do you want to proceed?", " ❯ 1. Yes", "   2. No"].join("\n"), true), ["Bash command", "rm x Do you want to proceed?"]);
  assert.deepEqual(lastWords(["● Saved it.   │", "              │", "  Ran 2 shell commands", "✻ Baked"].join("\n")), ["Saved it."]);
  assert.deepEqual(lastWords(["● Saved it.", `${" ".repeat(60)}+48 files edited`, "▔".repeat(40), "   What do you want to do?", "", "   ❯ 1. Stop", "     2. Wait", "[hc] only its screen"].join("\n"), true), ["What do you want to do?"]);
  assert.deepEqual(lastWords(["● Waiting.", "  ⎿  You've hit your weekly limit · resets Dec 31, 1am", "", "▔".repeat(40), "  What do you want to do?", "  ❯ 1. Stop"].join("\n"), true), ["You've hit your weekly limit · resets Dec 31, 1am"]);
  assert.deepEqual([lastWords("$ ls\nfile"), lastWords(null)], [[], []]);
});

test("agentNotices lists blocked and finished agents until dismissed in that state", () => {
  const a = (address, status, since, extra) => ({ address, status, since, seq: 1, space_name: "repo", title: "✳ Fix it", tab_name: "1", program: { name: "Claude Code" }, ...extra });
  const list = [a("t1", "done", 100), a("t2", "blocked", 50, { pane_name: "api" }), a("t3", "working", 300), a("t4", "idle", 400), a("t5", "done", null, { title: "" })];
  assert.deepEqual(agentNotices(list).map((n) => [n.id, n.title, n.status.name]), [["agent-t1@100", "Fix it", "Ready"], ["agent-t2@50", "api", "Needs you"], ["agent-t5@1", "1", "Ready"]]);
  assert.deepEqual(groupNotifications(agentNotices(list)).map((g) => g.brief), ["1 needs you", "2 ready"]);
  assert.deepEqual(agentNotices(list, { t1: "agent-t1@100", t2: "agent-t2@40" }).map((n) => n.address), ["t2", "t5"]);
});

test("unseen gives what came since you last looked, and nothing before the first record", () => {
  const [a, b, a2] = [{ id: "1", at: 5 }, { id: "2", at: 6 }, { id: "1", at: 9 }];
  assert.deepEqual([unseen([a], null), see([a], null), see([], null)], [[], ["1@5"], []]);
  const seen = see([a], []);
  assert.deepEqual(unseen([a2, b, a], seen), [a2, b], "one that changed again is new");
  assert.equal(see([a], seen), seen);
  assert.deepEqual(see([b, a], seen), ["2@6", "1@5"]);
  assert.equal(see(Array.from({ length: 400 }, (_, i) => ({ id: i, at: 0 })), seen).length, 300);
});

test("visits joins what one person did at about the same time", () => {
  const u = (minutesAgo, by, kind, ...lines) => ({ by, kind, at: 1e12 - minutesAgo * 60000, lines });
  assert.deepEqual(visits([u(0, "Ann", "moved to Closed"), u(2, "Ann", "commented", "b"), u(9, "Ann", "commented", "a"), u(30, "Ann", "commented", "old"), u(31, "Bob", "assigned to you")]), [
    { by: "Ann", at: 1e12, kinds: ["commented", "moved to Closed"], comments: [["a"], ["b"]] },
    { by: "Ann", at: 1e12 - 30 * 60000, kinds: ["commented"], comments: [["old"]] },
    { by: "Bob", at: 1e12 - 31 * 60000, kinds: ["assigned to you"], comments: [] },
  ]);
  assert.deepEqual(visits([]), []);
  assert.deepEqual(["Ann Lee Smith", "ann", ""].map(initials), ["AS", "A", ""]);
});

test("parseJira keeps what others really changed since you last worked on an issue", () => {
  const now = Date.parse("2026-12-29T20:00:00Z");
  const who = (id, accountType = "atlassian") => ({ accountId: id, displayName: `${id} Smith`, accountType });
  const at = (hoursAgo) => new Date(now - hoursAgo * 3600000).toISOString().replace("Z", "+0000");
  const change = (hoursAgo, by, ...items) => ({ created: at(hoursAgo), author: who(by), items });
  const say = (hoursAgo, author, ...content) => ({ created: at(hoursAgo), author, body: { type: "doc", content: [{ type: "mediaSingle" }, { type: "paragraph", content }] } });
  const text = (t) => ({ type: "text", text: t });
  const status = (to) => ({ field: "status", toString: to });
  const issue = (key, { histories = [], comments = [], ...fields } = {}) => ({ key, changelog: { histories },
    fields: { summary: `about ${key}`, status: { statusCategory: { key: "new" } }, created: at(900), creator: who("ann"), comment: { comments }, ...fields } });
  const read = (issues, seen) => parseJira(JSON.stringify({ issues }), { me: "me", site: "x.jira.com", now, read: seen }).map((n) => [n.repo, n.reason, n.detail, n.loud]);

  assert.deepEqual(read([
    issue("A-1", { histories: [change(1, "ann", status("Closed"), { field: "Sprint", toString: "4" })], comments: [say(2, who("ann"), text("works "), text("now"))] }),
    issue("A-2", { comments: [say(3, who("bob"), { type: "mention", attrs: { id: "me", text: "@me" } }, text(" look"))] }),
    issue("A-3", { histories: [change(4, "bob", { field: "assignee", to: "me" })], assignee: who("me") }),
    issue("A-4", { created: at(5), assignee: who("me") }),
  ]), [
    ["A-1", "moved to Closed", "ann: works now", false], ["A-2", "mentioned you", "bob: @me look", true],
    ["A-3", "assigned to you", "bob Smith", true], ["A-4", "assigned to you", "ann Smith", true],
  ]);
  assert.deepEqual(read([
    issue("B-1", { histories: [change(1, "ann", { field: "Sprint", toString: "4" }, { field: "priority", toString: "High" })] }),
    issue("B-2", { histories: [change(1, "me", status("Closed"))], comments: [say(2, who("ann"), text("done?"))] }),
    issue("B-3", { comments: [say(100, who("ann"), text("old"))] }),
    issue("B-4", { comments: [say(1, who("bot", "app"), text("build 7 passed"))] }),
    issue("B-5", { histories: [change(1, "ann", { field: "assignee", to: "me" })], assignee: who("me"), status: { statusCategory: { key: "done" } } }),
  ]), []);
  const seen = issue("C-1", { histories: [change(1, "ann", status("Open"))], comments: [say(3, who("ann"), text("hi"))] });
  assert.deepEqual(read([seen], { "C-1": now - 2 * 3600000 }), [["C-1", "moved to Open", "ann Smith", false]]);
  assert.deepEqual(read([seen], { "C-1": now - 3600000 }), []);
  assert.equal(parseJira('{"errorMessages":["no"]}', { me: "me" }), null);

  const closed = { status: { statusCategory: { key: "done" } } };
  const list = parseJira(JSON.stringify({ issues: [
    issue("D-1", { histories: [change(1, "ann", status("Closed"))], ...closed, assignee: who("me") }), issue("D-2", { histories: [change(2, "ann", status("In Progress"))], reporter: who("me") }),
    issue("D-3", { comments: [say(30, who("ann"), text("hm"))] }), issue("D-4", { comments: [say(4, who("ann"), { type: "mention", attrs: { id: "me", text: "@me" } })] }),
  ] }), { me: "me", site: "x.jira.com", now });
  assert.deepEqual(list.map((n) => [n.repo, n.group, n.role]), [["D-1", "finished", "assigned"], ["D-2", "moved", "reported"], ["D-4", "needs", "watching"], ["D-3", "comments", "watching"]]);
  assert.deepEqual(groupNotifications(list).map((g) => g.brief), ["1 needs you", "1 comment", "1 moved", "1 finished"]);
  const [busy] = parseJira(JSON.stringify({ issues: [issue("E-1", { comments: [say(3, who("ann"), text("one")), say(2, who("ann"), text("two"))], histories: [change(1, "ann", status("Closed"))] })] }), { me: "me", site: "x.jira.com", now });
  assert.deepEqual(busy.updates.map((u) => [u.kind, u.lines]), [["moved to Closed", []], ["commented", ["two"]], ["commented", ["one"]]]);
  const shown = (view) => jiraShown(list, jiraView(view), now).map((n) => n.repo);
  assert.deepEqual(shown(null), ["D-1", "D-2", "D-4", "D-3"]);
  assert.deepEqual(shown({ off: ["watching"], days: 3 }), ["D-1", "D-2", "D-4"]);
  assert.deepEqual(shown({ off: ["assigned", "bad"], days: 1 }), ["D-2", "D-4"]);
  assert.deepEqual(jiraView({ off: ["bad"], days: 5 }), { off: [], days: 3 });

  const p = (...content) => ({ type: "paragraph", content });
  const li = (...content) => ({ type: "listItem", content });
  assert.deepEqual(commentLines({ type: "doc", content: [
    p(text("one"), { type: "hardBreak" }, text("two "), { type: "mention", attrs: { text: "@me" } }), { type: "mediaSingle" }, p(),
    { type: "bulletList", content: [li(p(text("a")), { type: "bulletList", content: [li(p(text("b")))] }), li(p(text("c")))] },
    { type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", content: [p(text("x"))] }, { type: "tableCell", content: [p(text("y"))] }] }] },
  ] }), ["one", "two @me", "• a", "• b", "• c", "x · y"]);
});

test("groupNotifications puts what needs you first and releases last, leaving out empty groups", () => {
  const n = (id, reason, type = "PullRequest") => ({ id, reason, type });
  const groups = groupNotifications([n(1, "watching", "Release"), n(2, "commented"), n(3, "mentioned"), n(4, "your thread"), n(5, "review requested"), n(6, "mentioned", "Release"), n(7, "CI", "CheckSuite")]);
  assert.deepEqual(groups.map((g) => [g.id, g.items.map((x) => x.id)]), [["needs", [3, 5, 6]], ["yours", [4, 7]], ["following", [2]], ["releases", [1]]]);
  assert.deepEqual(groups.map((g) => g.brief), ["3 need you", "2 yours", "1 following", "1 release"]);
  assert.deepEqual(groupNotifications([n(1, "mentioned")]).map((g) => g.brief), ["1 needs you"]);
  assert.deepEqual(groupNotifications([{ ...n(1, "commented", "Jira"), group: "comments" }, { ...n(2, "mentioned you", "Jira"), loud: true }]).map((g) => [g.brief, g.items[0].id]), [["1 needs you", 2], ["1 comment", 1]]);
  assert.deepEqual(groupNotifications([]), []);
});

test("bestAgent picks the agent that knows a pull request best", () => {
  const agent = (address, extra = {}) => ({ address, status: "idle", title: address, space_name: "", since: 1, ...extra });
  const pick = (list, near) => bestAgent(list, near, "25")?.address ?? null;
  const at = (clone, named) => ({ clone, named });
  assert.equal(pick([agent("a"), agent("b")], { a: at(false, 1), b: at(true, 0) }), "b", "its folder is the repository");
  assert.equal(pick([agent("a"), agent("b")], { a: at(true, 0), b: at(false, 18) }), "b", "it worked on it from another folder");
  assert.equal(pick([agent("a"), agent("b")], { a: at(true, 2), b: at(true, 9) }), "b", "it names the pull request more");
  assert.equal(pick([agent("a"), agent("b", { title: "app PR 25 comment" }), agent("c", { title: "app PR 250" })], { a: at(true, 9), b: at(true, 1), c: at(true, 9) }), "b", "its title has the number");
  assert.equal(pick([agent("a", { status: "working", since: 9 }), agent("b")], { a: at(true, 0), b: at(true, 0) }), "b", "it is free");
  assert.equal(pick([agent("a", { status: "blocked" }), agent("b")], { a: at(true, 9), b: at(false, 1) }), "b", "the other waits for an answer");
  assert.equal(pick([agent("a"), agent("b")], { a: at(false, 0) }), null);
  assert.deepEqual(bestAgent([agent("m/t1", { title: "✳ Fix it", space_name: "app" })], { "m/t1": at(true, 0) }, "25"), { address: "m/t1", name: "app", title: "Fix it" });
});

test("finder.py tells which agents are in a clone and name the pull request", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "finder-test-"));
  const put = (file, body) => { fs.mkdirSync(path.dirname(path.join(home, file)), { recursive: true }); fs.writeFileSync(path.join(home, file), body); };
  const clone = (name, url) => { execFileSync("git", ["init", "-q", path.join(home, name)]); execFileSync("git", ["-C", path.join(home, name), "remote", "add", "upstream", url]); return path.join(home, name); };
  put(".claude/sessions/7.json", JSON.stringify({ sessionId: "s7", name: "one" }));
  put(".claude/projects/-app/s7.jsonl", "see https://github.com/o/app/pull/25/files\nhttps://github.com/o/app/pull/250 https://github.com/o/app/pull/25\nhttps://github.com/o/app/pull/25");
  const agents = [
    { address: "t1", pid: 7, cwd: clone("app", "git@github.com:O/App.git"), title: "" },
    { address: "t2", pid: 8, cwd: clone("app2", "https://github.com/o/app2"), title: "one" },
    { address: "t3", pid: 9, cwd: path.join(home, "gone"), title: "two" },
  ];
  const out = execFileSync("python3", [new URL("finder.py", import.meta.url).pathname, JSON.stringify({ repo: "o/app", number: "25", agents, folders: [path.join(home, "app2")] })], { env: { ...process.env, HOME: home }, encoding: "utf8" });
  assert.deepEqual(JSON.parse(out), { agents: { t1: { clone: true, named: 3 }, t2: { clone: false, named: 3 }, t3: { clone: false, named: 0 } }, folder: path.join(home, "app") }, "the clone beside app2");
});

test("fleetPoints adds up the machines' CPU use by their CPUs", () => {
  const M = 60000, cards = [{ name: "a", state: "connected" }, { name: "b", state: "connected" }, { name: "c", state: "lost" }, { name: "d", state: "connected" }];
  const samples = new Map([["a", { cpus: 30 }], ["b", { cpus: 10 }], ["c", { cpus: 10 }]]);
  const history = new Map([["a", [{ at: 0, cpu: 100 }, { at: M, cpu: 20 }, { at: 2 * M, cpu: 40 }, { at: 3 * M, cpu: 40 }]], ["b", [{ at: 0, cpu: 20 }, { at: M, cpu: 60 }]], ["c", [{ at: 0, cpu: 100 }]], ["d", [{ at: 0, cpu: 100 }]]]);
  assert.deepEqual(fleetPoints(cards, history, samples), [{ at: 0, cpu: 80 }, { at: M, cpu: 30 }, { at: 2 * M, cpu: 45 }, { at: 3 * M, cpu: 40 }]);
  assert.deepEqual(fleetPoints(cards, new Map(), samples), []);
});

test("toggleView keeps one of each group on", () => {
  const on = (view) => Object.keys(view).filter((k) => view[k]).join(" ");
  const click = (...keys) => on(keys.reduce(toggleView, readView({ old: true })));
  assert.deepEqual([click(), click("read"), click("read", "unread"), click("unread"), click("unread", "read")],
    ["unread open merged closed", "unread read open merged closed", "read open merged closed", "read open merged closed", "unread open merged closed"]);
  assert.deepEqual([click("merged"), click("merged", "closed"), click("merged", "closed", "open")], ["unread open closed", "unread open", "unread merged closed"]);
  assert.equal(on(readView({ read: true, merged: false })), "unread read open closed");
});

test("stateOf tells open, merged and closed apart", () => {
  const of = (type, state) => stateOf({ type, status: state && { state } });
  assert.deepEqual([of("PullRequest", "open"), of("PullRequest", "draft"), of("PullRequest", "merged"), of("PullRequest", "closed"), of("Issue", "open"), of("Issue", "merged"), of("Release"), of("Agent", "blocked")],
    ["open", "open", "merged", "closed", "open", "closed", null, null]);
});

test("averageGpus evens out a GPU that works in bursts", () => {
  const gpu = (name, busy) => ({ name, busy });
  let recent = [], gpus;
  for (const [secs, busy] of [[0, 100], [30, 0], [60, 90], [90, 10]]) ({ recent, gpus } = averageGpus(recent, secs * 1000, [gpu("Arc", 2), gpu("RTX", busy)]));
  assert.deepEqual([gpus.map((g) => [g.busy, g.average]), gpuUse(gpus)], [[[2, 2], [10, 50]], 50]);
  assert.equal(gpuTip(gpus[1]), "RTX · 50% busy over 2 minutes, 10% now · shares the machine's memory");
  ({ gpus } = averageGpus(recent, 150 * 1000, [gpu("Arc", 2), gpu("RTX", 20)]));
  assert.equal(gpus[1].average, 40, "older readings are gone");
  assert.equal(averageGpus(recent, 100 * 1000, [gpu("RTX", 20)]).gpus[0].average, 20, "another list of GPUs starts over");
  assert.deepEqual([gpuUse([gpu("M5", 7)]), gpuUse([]), gpuUse(undefined)], [7, null, null]);
});
