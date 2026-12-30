import { test } from "node:test";
import assert from "node:assert/strict";
import { viewOf, arrangeAgents, markRecent, machineOf, parseRepo, parsePulls, pullQuery, worstPull, numbersIn, pullsOf, missingPulls } from "./view.js";

test("viewOf fills defaults and drops unknown values", () => {
  assert.deepEqual(viewOf(null), {
    sort: "listed", dir: { listed: "asc", status: "desc", recent: "desc", name: "asc" }, idle: "show", helpers: "show",
  });
  const v = viewOf({ sort: "name", dir: { name: "desc", status: "up" }, layout: "tiles", idle: "hide" }, true);
  assert.equal(v.sort, "name");
  assert.equal(v.dir.name, "desc");
  assert.equal(v.dir.status, "desc");
  assert.equal(v.idle, "hide");
  assert.equal(v.helpers, "fold");
});

const item = (address, space, state, extra = {}) => ({ agent: { address, space, ...extra }, state });
const at = (changed = {}, names = {}) => ({
  group: (i) => ({ s1: 0, s2: 1 })[i.agent.space] ?? 9,
  index: (a) => Number(a.address.slice(1)),
  changed: (a) => changed[a.address] ?? 0,
  name: (a) => names[a.address] ?? "",
});
const ids = (list) => list.map((i) => i.agent.address);

test("arrangeAgents groups by space, then sorts by the chosen key", () => {
  const items = [item("t1", "s2", "idle"), item("t2", "s1", "working"), item("t3", "s1", "blocked"), item("t4", "s2", "done")];
  assert.deepEqual(ids(arrangeAgents(items, viewOf({}), at())), ["t2", "t3", "t1", "t4"]);
  assert.deepEqual(ids(arrangeAgents(items, viewOf({ sort: "listed", dir: { listed: "desc" } }), at())), ["t3", "t2", "t4", "t1"]);
  assert.deepEqual(ids(arrangeAgents(items, viewOf({ sort: "status" }), at())), ["t3", "t2", "t4", "t1"]);
  assert.deepEqual(ids(arrangeAgents(items, viewOf({ sort: "status", dir: { status: "asc" } }), at())), ["t2", "t3", "t1", "t4"]);
  assert.deepEqual(ids(arrangeAgents(items, viewOf({ sort: "recent" }), at({ t1: 5, t4: 9, t2: 1, t3: 2 }))), ["t3", "t2", "t4", "t1"]);
  const names = { t1: "beta 10", t4: "Beta 9", t2: "z", t3: "a" };
  assert.deepEqual(ids(arrangeAgents(items, viewOf({ sort: "name" }), at({}, names))), ["t3", "t2", "t4", "t1"]);
});

test("arrangeAgents lists each status newest first, in either direction", () => {
  const items = [item("t1", "s1", "idle"), item("t2", "s1", "idle"), item("t3", "s1", "working"), item("t4", "s1", "working")];
  const changed = { t1: 1, t2: 5, t3: 2, t4: 7 };
  const same = { ...at(changed), group: () => 0 };
  assert.deepEqual(ids(arrangeAgents(items, viewOf({ sort: "status" }), same)), ["t4", "t3", "t2", "t1"]);
  assert.deepEqual(ids(arrangeAgents(items, viewOf({ sort: "status", dir: { status: "asc" } }), same)), ["t2", "t1", "t4", "t3"]);
});

test("arrangeAgents hides idle agents but keeps focused and pinned ones", () => {
  const items = [item("t1", "s1", "idle"), item("t2", "s1", "idle", { focused: true }), item("t3", "s1", "idle", { pinned: true }), item("t4", "s1", "done")];
  assert.deepEqual(ids(arrangeAgents(items, viewOf({ idle: "hide" }), at())), ["t2", "t3", "t4"]);
});

test("markRecent moves agents idle under 4 hours to their own group", () => {
  const now = 10_000_000;
  const items = [item("t1", "s1", "idle"), item("t2", "s1", "idle"), item("t3", "s1", "working"), item("t4", "s1", null), item("t5", "s1", "idle")];
  const since = { t1: now - 60_000, t2: now - 18_000_000, t3: now - 60_000, t4: now - 1_000, t5: 0 };
  assert.deepEqual(markRecent(items, now, (a) => since[a.address]).map((i) => i.state), ["recent", "idle", "working", "recent", "idle"]);
  const kept = arrangeAgents(items, viewOf({ idle: "hide" }), { ...at(), group: () => 0 });
  assert.deepEqual(ids(kept), ["t1", "t3", "t4"]);
});

test("machineOf names another machine, and nothing for this one", () => {
  assert.equal(machineOf("box-1/t5"), "box-1");
  assert.equal(machineOf("t5"), null);
});

test("parseRepo puts upstream first and adds the branch's name on GitHub", () => {
  const config = [
    "remote.origin.url git@github.com:Me/tool.git", "remote.fork.url https://github.com/you/tool",
    "remote.upstream.url git@github.com-work:org/tool.git", "branch.fix.merge refs/heads/fix/crash", "branch.main.merge refs/heads/main",
  ].join("\n");
  assert.deepEqual(parseRepo("fix\n", config), { repos: ["org/tool", "me/tool", "you/tool"], heads: ["fix", "fix/crash"] });
  assert.deepEqual(parseRepo("", ""), { repos: [], heads: [] });
});

const node = (number, extra = {}) => ({
  number, title: `t${number}`, url: `https://github.com/org/tool/pull/${number}`, state: "OPEN", isDraft: false, reviewDecision: null,
  headRefName: `b${number}`, headRepository: { nameWithOwner: "Me/tool" }, repository: { nameWithOwner: "Org/tool" }, commits: { nodes: [] }, ...extra,
});
const checks = (state) => ({ commits: { nodes: [{ commit: { statusCheckRollup: { state } } }] } });

test("parsePulls reads states, adds named pull requests and drops closed ones", () => {
  const out = parsePulls(JSON.stringify({ data: {
    viewer: { pullRequests: { nodes: [node(1, checks("SUCCESS")), node(2, { ...checks("SUCCESS"), reviewDecision: "CHANGES_REQUESTED" }), node(3, checks("PENDING")), node(4)] } },
    p0: { pullRequest: node(5, checks("FAILURE")) }, p1: { pullRequest: node(6, { state: "MERGED" }) }, p2: null, p3: { pullRequest: node(1, checks("SUCCESS")) },
  } }));
  assert.deepEqual(out.map((p) => [p.number, p.state]), [[1, "passed"], [2, "changes"], [3, "running"], [4, "none"], [5, "failing"]]);
  assert.equal(worstPull(out), "failing");
  assert.equal(worstPull([out[0], out[3]]), "passed");
  assert.equal(parsePulls("gh: not logged in"), null);
  assert.match(pullQuery([{ repo: "org/tool", number: 5 }]), /p0: repository\(owner: "org", name: "tool"\) \{ pullRequest\(number: 5\)/);
});

test("numbersIn reads pull request numbers and marks bare ones unsure", () => {
  const read = (s) => numbersIn(s).map((n) => `${n.repo ?? ""}#${n.number}${n.sure ? "" : "?"}`);
  assert.deepEqual(read("zlib-ng PR 2552 benchmarks"), ["#2552"]);
  assert.deepEqual(read("Wait for CI on #2636"), ["#2636?"]);
  assert.deepEqual(read("snxd/deploy PR 66"), ["snxd/deploy#66"]);
  assert.deepEqual(read("Rebase PRs 12, #15 and 18"), ["#12", "#15", "#18"]);
  assert.deepEqual(read("see https://github.com/org/tool/pull/7"), ["org/tool#7"]);
  assert.deepEqual(read("Wait for the 7.2 PR, 3 solutions, PR 123456789"), []);
});

test("pullsOf finds an agent's pull requests by branch, title, task and helper", () => {
  const pulls = parsePulls(JSON.stringify({ data: { viewer: { pullRequests: { nodes: [node(1), node(2), node(3), node(4)] } } } }));
  const at = (texts, repos = [], heads = []) => ({ texts, repos, heads });
  const numbers = (...work) => pullsOf(work, pulls).map((p) => p.number);
  assert.deepEqual(numbers(at([], ["org/tool", "me/tool"], ["b1"])), [1]);
  assert.deepEqual(numbers(at([], ["else/tool"], ["b1"])), []);
  assert.deepEqual(numbers(at(["PR 2 benchmarks", "Wait for CI on #3"], ["org/tool"]), at([], ["me/tool"], ["b4"])), [2, 3, 4]);
  assert.deepEqual(numbers(at(["Tool PR 2"])), [2]);
  assert.deepEqual(numbers(at(["PR 2"], ["else/other"])), []);
  assert.deepEqual(numbers(at(["else/tool PR 2"], ["org/tool"])), []);
});

test("missingPulls asks for named pull requests outside the list, not bare numbers", () => {
  const pulls = [{ repo: "org/tool", number: 1 }];
  const work = [{ texts: ["PR 1", "PR 9", "#8", "else/x PR 4"], repos: ["org/tool", "me/tool"] }, { texts: ["PR 9"], repos: ["org/tool"] }, { texts: ["PR 7"], repos: [] }];
  assert.deepEqual(missingPulls(work, pulls), [{ repo: "org/tool", number: 9 }, { repo: "else/x", number: 4 }]);
});
