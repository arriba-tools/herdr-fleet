import { test } from "node:test";
import assert from "node:assert/strict";
import { machineOf, kind, row, fleet, counts, age, resting, cpuSample, columns } from "./model.js";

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

test("resting folds idle agents and ones done over 12 hours ago", () => {
  const now = 100 * 3600 * 1000;
  assert.equal(resting({ status: "idle", since: now }, now), true);
  assert.equal(resting({ status: "done", since: now - 13 * 3600 * 1000 }, now), true);
  assert.equal(resting({ status: "done", since: now - 3600 * 1000 }, now), false);
  assert.equal(resting({ status: "done", since: null }, now), false);
  assert.equal(resting({ status: "working", since: 0 }, now), false);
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
    at: 7, busy: 50, cpus: 3, mem: 41.5,
    cores: [{ busy: 20, efficiency: true }, { busy: 70, efficiency: false }, { busy: 60, efficiency: false }],
  });
});

test("columns puts each card in the shortest column", () => {
  const cols = columns([{ h: 5 }, { h: 1 }, { h: 1 }, { h: 1 }], 2, (c) => c.h);
  assert.deepEqual(cols.map((c) => c.map((x) => x.h)), [[5], [1, 1, 1]]);
});
