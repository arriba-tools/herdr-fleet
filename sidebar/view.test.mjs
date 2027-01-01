import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { viewOf, arrangeAgents, markRecent, machineOf, ago, shortPath, parseWrote, linkOf, threadsQuery, parseThreads, fit } from "./view.js";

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

test("ago picks the largest whole unit", () => {
  assert.deepEqual([5000, 5 * 60000, 3 * 3600000 + 1, 50 * 3600000].map(ago), ["now", "5m", "3h", "2d"]);
});

test("shortPath starts at the agent's folder or home and keeps a long path's end", () => {
  const short = (path) => shortPath(path, "/Users/x", "/Users/x/Source/app");
  assert.equal(short("/Users/x/Source/app"), ".");
  assert.equal(short("/Users/x/Source/app/src/ui"), "src/ui");
  assert.equal(short("/Users/x/Source/apple"), "~/Source/apple");
  assert.equal(short("/opt/data"), "/opt/data");
  assert.equal(short("/Users/x/Source/a-long-project-name/results/2026/graphs"), "…/results/2026/graphs");
});

test("parseWrote groups files into output and folders", () => {
  const file = (path, at) => ({ path, at });
  const pad = "/private/tmp/claude-1/p/s/scratchpad";
  const files = [
    file("/Users/x/app/src/a.js", 9), file(`${pad}/shots/plot.png`, 8), file(`${pad}/try.py`, 7),
    file("/Users/x/app/src/b.js", 6), file("/Users/x/other/plot.svg", 5), file("/Users/x/app/README.md", 4),
  ];
  const w = parseWrote(`noise\n${JSON.stringify({ home: "/Users/x", scratch: [pad], files })}\n`, "/Users/x/app");
  assert.deepEqual(w.folders.items.map((f) => f.name), ["src", "scratchpad", "other", "app"]);
  assert.deepEqual(w.folders.items.map((f) => f.path), ["/Users/x/app/src", pad, "/Users/x/other", "/Users/x/app"]);
  assert.equal(w.root, "/Users/x/app");
  assert.deepEqual(w.output.items.map((f) => [f.name, f.where]), [["plot.png", "scratchpad"]], "one of each picture, the newest");
  const many = parseWrote(JSON.stringify({ home: "/h", scratch: [], links: [], files: Array.from({ length: 40 }, (_, i) => file(`/h/a/${i}.png`, 40 - i)) }), "/h");
  assert.deepEqual([many.output.items.length, many.output.more, many.folders.items.length], [30, 10, 1]);
  assert.equal(many.output.items[0].where, "~/a", "an agent at home has no folder of its own");
  const win = parseWrote(JSON.stringify({ home: "C:\\Users\\x", scratch: [], links: [], files: [file("D:\\app\\src\\a.png", 1)] }), "D:/app");
  assert.deepEqual([win.output.items[0].path, win.output.items[0].where, win.root], ["D:/app/src/a.png", "src", "D:/app"]);
  const linked = (urls, remote) => parseWrote(JSON.stringify({ home: "/h", scratch: [], files: [], links: urls.map((url, i) => ({ url, at: 9 - i, label: "" })) }), "/h", remote);
  const pages = linked(["https://github.com/a/b/pull/7#issuecomment-1", "https://github.com/a/b/pull/7", "http://localhost:3000/x"]).links.items;
  assert.deepEqual(pages.map((l) => [l.name, l.where, l.at]), [["b #7", "pull request", 9], ["localhost:3000", "/x", 7]]);
  assert.deepEqual([pages[0].url, pages[0].page], ["https://github.com/a/b/pull/7#issuecomment-1", "https://github.com/a/b/pull/7"]);
  assert.equal(linked(["http://127.0.0.1:80/"], true), null, "another machine's own pages can't be opened here");
  for (const text of ["", "oops", '{"home":"/h","scratch":[],"files":[]}']) assert.equal(parseWrote(text, "/h"), null);
});

test("the newest video has a tile among newer pictures", () => {
  const shots = Array.from({ length: 9 }, (_, i) => `f${i}.png`);
  const names = (files) => parseWrote(JSON.stringify({ home: "/h", scratch: [], links: [], files: files.map((name, i) => ({ path: `/h/a/${name}`, at: 99 - i })) }), "/h").output.items.map((f) => f.name);
  assert.deepEqual(names([...shots, "new.mp4", "old.mp4"]), [...shots.slice(0, 5), "new.mp4", ...shots.slice(5), "old.mp4"]);
  assert.deepEqual(names(["new.mp4", ...shots, "old.mp4"]), ["new.mp4", ...shots, "old.mp4"], "one that is new enough stays in its place");
});

test("wrote.py finds the videos an agent leaves rendering in another folder", () => {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "wrote-test-")));
  const home = path.join(top, "home"), repo = path.join(home, "repo"), film = path.join(home, "film"), rare = path.join(home, "rare"), sid = "11111111-2222-3333-4444-555555555555";
  const now = Date.now() / 1000;
  const put = (file, ago, body = "x") => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); fs.utimesSync(file, now - ago, now - ago); return file; };
  const lines = [], stamp = (ago) => new Date((now - ago) * 1000).toISOString();
  const say = (ago, content) => lines.push(JSON.stringify({ message: { content: [content] }, timestamp: stamp(ago), cwd: repo }));
  const run = (id, from, to, input, result = "") => { say(from, { type: "tool_use", id, name: "Bash", input }); say(to, { type: "tool_result", tool_use_id: id, content: result }); };

  run("a", 9000, 8999, { command: `cd ${film}; ./render.sh`, run_in_background: true });
  const movie = put(path.join(film, "final", "movie.mp4"), 7000);
  put(path.join(film, "final", "notes.txt"), 7000);
  for (let i = 0; i < 400; i++) put(path.join(film, "frames", `${i}.png`), 7000);
  lines.push(JSON.stringify({ type: "queue-operation", timestamp: stamp(6000), content: "<task-notification>\n<tool-use-id>a</tool-use-id>\n</task-notification>" }));
  put(path.join(film, "someone-elses.mp4"), 5000);
  const cut = put(path.join(film, "cut.mov"), 4005);
  run("b", 4010, 4000, { command: `cd ${film} && ./cut.sh` }, "A".repeat(5 << 20));
  for (let i = 0; i < 3; i++) run(`c${i}`, 3000 - i, 2999 - i, { command: `cd ${film} && ls` });
  put(path.join(rare, "other.mp4"), 2005);
  run("d", 2010, 2000, { command: `cd ${rare} && ls` });
  run("e", 1800, 1799, { command: `cd ${rare} && nohup ./join.sh --out=joined.mp4 > join.log &` });
  const joined = put(path.join(rare, "joined.mp4"), 900);
  put(path.join(rare, "join.log"), 900);

  put(path.join(home, ".claude", "projects", "-repo", `${sid}.jsonl`), 0, `${lines.join("\n")}\n`);
  put(path.join(home, ".claude", "sessions", "42.json"), 0, JSON.stringify({ sessionId: sid, name: "my agent" }));
  fs.mkdirSync(repo, { recursive: true });
  const r = spawnSync("python3", [new URL("wrote.py", import.meta.url).pathname, "42", repo, ""], { env: { ...process.env, HOME: home, TMPDIR: top }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).files.map((f) => f.path), [joined, cut, movie]);
});

test("links to the tabs of one pull request are one link, to the newest", () => {
  const links = ["https://github.com/a/b/pull/7/files", "https://github.com/a/b/pull/7", "https://github.com/a/b/pull/7/commits/abc#x", "https://github.com/a/b/pull/71", "https://github.com/a/b/issues/8#issuecomment-1"].map((url, i) => ({ url, at: 9 - i, label: "" }));
  const { items } = parseWrote(JSON.stringify({ home: "/h", scratch: [], files: [], links }), "/h").links;
  assert.deepEqual(items.map((l) => [l.name, l.page, l.url]), [
    ["b #7", "https://github.com/a/b/pull/7", links[0].url], ["b #71", links[3].url, links[3].url], ["b #8", "https://github.com/a/b/issues/8", links[4].url]]);
  const pages = items.map((l) => l.page);
  assert.match(threadsQuery(pages), /^query \{ n0: repository\(owner: "a", name: "b"\) \{ issueOrPullRequest\(number: 7\)/);
  const pull = (extra) => ({ n0: { issueOrPullRequest: { title: "Fix it", state: "OPEN", isDraft: false, reviewDecision: null, commits: { nodes: [] }, ...extra } } });
  const parsed = (data) => parseThreads(JSON.stringify({ data }), pages);
  const checks = (state) => ({ commits: { nodes: [{ commit: { statusCheckRollup: { state } } }] } });
  assert.deepEqual(parsed({ ...pull({ isDraft: true }), n1: null, n2: { issueOrPullRequest: { title: "Bug", issueState: "CLOSED" } } }), [{ title: "Fix it", state: "open", draft: true }, {}, { title: "Bug", state: "closed", draft: false }]);
  assert.deepEqual([checks("FAILURE"), checks("PENDING"), checks("SUCCESS"), { ...checks("SUCCESS"), reviewDecision: "CHANGES_REQUESTED" }, { ...checks("FAILURE"), state: "MERGED" }, { state: "CLOSED" }].map((extra) => parsed(pull(extra))[0].state),
    ["failing", "running", "passed", "changes", "merged", "closed"]);
  assert.deepEqual([parseThreads("gh: no", pages), parseThreads(undefined, pages)], [null, null]);
});

test("linkOf names the pages agents give most", () => {
  const link = (url, label) => { const l = linkOf({ url, at: 1, label }); return [l.icon, l.name, l.where]; };
  assert.deepEqual(link("https://github.com/o/app/issues/12"), ["issue", "app #12", "issue"]);
  assert.deepEqual(link("https://github.com/o/app/pull/12/files", "the fix"), ["pull-request", "app #12", "the fix"]);
  assert.deepEqual(link("https://github.com/o/app/releases/tag/1.8.0", "1.8.0"), ["release", "app 1.8.0", "release"], "words that only repeat the name are left out");
  assert.deepEqual(link("https://github.com/o/app/pull/12", "for `uv`"), ["pull-request", "app #12", "for uv"]);
  assert.deepEqual(link("https://gist.githubusercontent.com/me/0123/raw/plot-1.svg"), ["link", "plot-1.svg", "gist"]);
  assert.deepEqual(link(`https://github.com/o/app/commit/${"c".repeat(40)}`), ["link", "app ccccccc", "commit"]);
  assert.deepEqual(link("https://github.com/o/app"), ["link", "app", "o/app"]);
  assert.deepEqual(link("https://github.com/o/app/blob/main/docs/a%20b.md"), ["link", "a b.md", "o/app"]);
  assert.deepEqual(link("https://gist.github.com/me/0123456789abcdef"), ["link", "gist 0123456", "gist"]);
  assert.deepEqual(link("https://x.atlassian.net/browse/AB-12?focusedCommentId=1"), ["jira", "AB-12", "Jira issue"]);
  assert.deepEqual(link("https://www.example.org/"), ["link", "example.org", ""]);
});

test("fit fills the width", () => {
  assert.deepEqual(fit({ w: 360, h: 180 }, 150), { w: 150, h: 75 });
  assert.deepEqual(fit({ w: 270, h: 360 }, 150), { w: 150, h: 200 });
});

test("wrote.py lists what an agent's own tools and commands wrote", () => {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "wrote-test-")));
  const home = path.join(top, "home"), repo = path.join(home, "repo"), tmp = path.join(top, "tmp"), sid = "11111111-2222-3333-4444-555555555555";
  const pad = path.join(tmp, "claude-1", "-repo", sid, "scratchpad");
  const now = Date.now() / 1000;
  const put = (file, ago, body = "x") => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); fs.utimesSync(file, now - ago, now - ago); return file; };
  const lines = [];
  const say = (ago, content) => lines.push(JSON.stringify({ timestamp: new Date((now - ago) * 1000).toISOString(), cwd: repo, message: { content: [content] } }));
  const call = (id, from, to, name, input) => { say(from, { type: "tool_use", id, name, input }); if (to != null) say(to, { type: "tool_result", tool_use_id: id }); };

  const edited = put(path.join(repo, "src", "edited.js"), 5000); // changed since by someone else
  call("a", 9000, 8999, "Edit", { file_path: edited });
  const named = put(path.join(home, "elsewhere", "out.csv"), 4005);
  call("b", 4010, 4000, "Bash", { command: `cd ${path.join(home, "elsewhere")} && python3 make.py > out.csv` });
  const unnamed = put(path.join(repo, "figs", "plot.png"), 3005, "a\0b");
  const inPad = put(path.join(pad, "notes.txt"), 3004);
  call("c", 3010, 3000, "Bash", { command: "make figures" });
  put(path.join(repo, "read.md"), 2500); // written between commands, by someone else
  call("d", 2400, 2399, "Bash", { command: "cat read.md" });
  for (let i = 0; i < 30; i++) put(path.join(repo, "checkout", `${i}.c`), 2005);
  call("e", 2010, 2000, "Bash", { command: "git switch other" });
  const later = put(path.join(home, "farm", "result.json"), 100);
  call("f", 1000, 999, "Bash", { command: `./farm.sh --out ${path.join(home, "farm", "result.json")}`, run_in_background: true });
  put(path.join(repo, "target", "app"), 95);
  call("g", 99, 90, "Bash", { command: "cargo build -o target/app" });
  put(path.join(home, ".claude", "projects", "-repo", "memory", "note.md"), 85);
  call("h", 86, 84, "Write", { file_path: path.join(home, ".claude", "projects", "-repo", "memory", "note.md") });
  const task = put(path.join(path.dirname(pad), "tasks", "b1.output"), 82);
  call("j", 83, 81, "Bash", { command: `cat > ${task}` });
  call("i", 80, 79, "Write", { file_path: path.join(repo, "deleted.js") });

  const text = (ago, type, words) => lines.push(JSON.stringify({ type, timestamp: new Date((now - ago) * 1000).toISOString(), message: { content: [{ type: "text", text: words }] } }));
  text(70, "assistant", "Opened [the fix](https://github.com/o/app/pull/7) and https://a.test/x. See https://example.com/no and https://a.test/${id}.");
  text(60, "user", "look at https://a.test/mine");
  text(50, "assistant", "https://github.com/o/app/pull/7");

  put(path.join(home, ".claude", "projects", "-repo", `${sid}.jsonl`), 0, `${lines.join("\n")}\n`);
  put(path.join(home, ".claude", "sessions", "42.json"), 0, JSON.stringify({ sessionId: sid, name: "my agent" }));
  const read = (...args) => {
    const r = spawnSync("python3", [new URL("wrote.py", import.meta.url).pathname, ...args], { env: { ...process.env, HOME: home, TMPDIR: tmp }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const w = read("42", repo, "");
  assert.deepEqual(w.files.map((f) => f.path), [later, inPad, unnamed, named, edited]);
  assert.deepEqual([w.scratch, w.home], [[pad], home]);
  assert.deepEqual(w.links.map((l) => [l.url, l.label]), [["https://github.com/o/app/pull/7", "the fix"], ["https://a.test/x", ""]]);
  assert.equal(read("7", repo, "my agent").files.length, 5, "found by the session's name");
  assert.equal(read("7", repo, "another").files.length, 0);
});
