import { test } from "node:test";
import assert from "node:assert/strict";
import { viewOf, arrangeAgents, markRecent } from "./view.js";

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
