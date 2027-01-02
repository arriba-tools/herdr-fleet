import { exec, run, setShared, shared, spaces } from "herdr";
import { later } from "./later.js";
import { parseNotifications, parseThreads, readView, threadsQuery, toggleView } from "./model.js";

export const GITHUB_EVERY = 2 * 60000;
// list holds the unread notifications and old the read ones, which are only read while the list shows them.
// turn counts changes, for the bar and the list to follow.
// acting holds what is being done to a pull request, by notification: {name, step, now}, the step being
// "busy" or "done" and now what to call it, such as "Merging". declined says why the last of these failed.
export const GITHUB = { list: null, old: null, at: 0, error: null, refused: null, turn: 0, acting: new Map(), declined: null };
let started = 0;
// Threads marked read here, kept out until GitHub's list catches up.
const read = new Map();

// What each thread holds, by its id and last change.
const threads = new Map();
const threadKey = (n) => `${n.id}@${n.at}`;
const withThreads = (list) => list.map((n) => ({ ...n, ...threads.get(threadKey(n)) }));
const BATCH = 8;

// Reads the threads that are due. Large queries are slow, so it asks for a few threads at a time.
async function readThreads() {
  const all = [...(GITHUB.list ?? []), ...(GITHUB.old ?? [])];
  const keep = new Set(all.map(threadKey));
  for (const key of threads.keys()) if (!keep.has(key)) threads.delete(key);
  // An open pull request is read again each time, since its checks change without a notification.
  const open = (GITHUB.list ?? []).filter((n) => n.type === "PullRequest" && ["open", "draft"].includes(n.status?.state) && Date.now() - (latest(n).readAt ?? 0) > FRESH_MS).slice(0, 2 * BATCH);
  const wanted = all.filter((n) => n.number && (!threads.has(threadKey(n)) || open.includes(n)));
  const batches = [];
  for (let i = 0; i < wanted.length; i += BATCH) batches.push(wanted.slice(i, i + BATCH));
  await Promise.all(batches.map(readSome));
}

async function readSome(items) {
  // gh fails when one thread can't be read, but still prints the rest.
  const r = await exec("gh", ["api", "graphql", "-f", `query=${threadsQuery(items)}`], { timeout: 30000 }).catch(() => null);
  const found = parseThreads(r?.stdout, items);
  if (!found) return;
  items.forEach((n, i) => threads.set(threadKey(n), { ...found[i], readAt: Date.now() }));
  if (GITHUB.list) GITHUB.list = withThreads(GITHUB.list);
  if (GITHUB.old) GITHUB.old = withThreads(GITHUB.old);
  GITHUB.turn++;
}

const FRESH_MS = 20000;
const latest = (n) => threads.get(threadKey(n)) ?? {};

// Reads an open pull request again unless it was just read: its checks may have finished since. Returns
// whether GitHub is still working out if it can be merged.
export async function refresh(n, force = false) {
  if (n.type !== "PullRequest" || !force && (n.status?.state !== "open" || Date.now() - (latest(n).readAt ?? 0) < FRESH_MS)) return false;
  await readSome([n]);
  return Boolean(latest(n).unsure);
}

// Unread notifications through gh, which already holds the login.
export async function readGithub(force = false) {
  const now = Date.now();
  if (!force && now - started < GITHUB_EVERY - 5000) return false;
  started = now;
  try {
    const r = await exec("gh", ["api", "notifications?per_page=50"], { timeout: 30000 });
    const list = r.code === 0 ? parseNotifications(r.stdout) : null;
    for (const [id, at] of read) if (Date.now() - at > 10 * 60000) read.delete(id);
    if (list) Object.assign(GITHUB, { list: withThreads(list.filter((n) => !read.has(n.id))), at: Date.now(), error: null });
    else GITHUB.error = (r.stderr || r.stdout || "gh failed").trim().split("\n")[0];
  } catch (e) {
    GITHUB.error = String(e?.message ?? e).split("\n")[0];
  }
  GITHUB.turn++;
  if (GITHUB.list) await readThreads();
  return true;
}

const view = () => readView(shared("fleet.githubView"));
export const githubView = view;
export function toggleGithub(key) {
  setShared("fleet.githubView", toggleView(view(), key));
  GITHUB.turn++;
  pollOld(true);
}

let startedOld = 0;
// The newest 50 hold the read ones. Runs in the bar, since the list may close before it is done.
export function pollOld(now = false) {
  if (!view().read || Date.now() - startedOld < (now ? FRESH_MS : GITHUB_EVERY - 5000)) return;
  startedOld = Date.now();
  later(async () => {
    const r = await gh("notifications?all=true&per_page=50");
    const list = r.code === 0 ? parseNotifications(r.stdout, (n) => n.unread === false || read.has(String(n.id))) : null;
    if (list) GITHUB.old = withThreads(list.map((n) => ({ ...n, read: true }))); else GITHUB.error = failure(r);
    GITHUB.turn++;
    if (list) await readThreads();
  });
}

const byTime = (list) => list.sort((a, b) => b.at - a.at);
// Moves the thread to the read ones at once; if GitHub refuses, it comes back and GITHUB.refused says why.
export async function markRead(id) {
  read.set(id, Date.now());
  const gone = GITHUB.list?.find((n) => n.id === id);
  if (GITHUB.list) GITHUB.list = GITHUB.list.filter((n) => n.id !== id);
  if (gone && GITHUB.old) GITHUB.old = byTime([{ ...gone, read: true }, ...GITHUB.old.filter((n) => n.id !== id)]);
  GITHUB.turn++;
  let r;
  try { r = await exec("gh", ["api", "-X", "PATCH", `notifications/threads/${id}`], { timeout: 30000 }); } catch (e) { r = { code: 1, stderr: String(e?.message ?? e) }; }
  GITHUB.turn++;
  if (r.code === 0) { GITHUB.refused = null; return true; }
  read.delete(id);
  if (GITHUB.old) GITHUB.old = GITHUB.old.filter((n) => n.id !== id);
  if (gone && GITHUB.list && !GITHUB.list.some((n) => n.id === id)) GITHUB.list = byTime([gone, ...GITHUB.list]);
  const text = `${r.stderr ?? ""}\n${r.stdout ?? ""}`;
  GITHUB.refused = /notifications" scope/.test(text) ? "gh auth refresh -h github.com -s notifications" : text.trim().split("\n")[0] || "gh failed";
  return false;
}

const gh = (...args) => exec("gh", ["api", ...args], { timeout: 30000 }).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
function failure(r) {
  const lines = `${r.stderr ?? ""}\n${r.stdout ?? ""}`.split("\n").map((line) => line.trim()).filter(Boolean);
  return (lines.find((line) => line.startsWith("gh: ")) ?? lines[0] ?? "gh failed").replace(/^gh: /, "");
}

const DONE_MS = 1500, COUNTED_MS = 2000, TRIES = 3;
const comment = (at, body) => gh("-X", "POST", `${at.replace("/pulls/", "/issues/")}/comments`, "-f", `body=${body}`);
// What each act is called while it runs, once done and when it fails.
const SAID = {
  approve: ["Approving", "Approved", "approve"], merge: ["Merging", "Merged", "merge"], both: ["Approving", "Merged", "approve"],
  rabbit: ["Asking CodeRabbit", "Asked CodeRabbit", "ask CodeRabbit about"], rebase: ["Asking Dependabot", "Asked for a rebase", "ask for a rebase of"], rerun: ["Starting the checks", "Checks started", "re-run the checks of"],
};
const said = (kind, how) => (kind !== "look" ? SAID[kind] : how.folder ? ["Starting an agent", "Started an agent", "start an agent for"] : [`Asking ${how.name}`, `Asked ${how.name}`, `ask ${how.name} about`]);
const ACTS = {
  // Claude Code takes a message while it works. hc waits for a draft of yours, and won't type into a dialog.
  look: async (at, _head, { address, folder }) => {
    const [, owner, name, , number] = at.split("/");
    const text = `The checks of https://github.com/${owner}/${name}/pull/${number} failed. Find the cause, then tell me what it is and the fix you suggest, before you change anything.`;
    if (folder) {
      const space = spaces().find((s) => !s.machine && s.folder === folder);
      await run(space ? "tab.new" : "space.new", { ...(space ? { space: space.id } : {}), folder, argv: ["claude"], task: text, focus: false });
      return { code: 0 };
    }
    const r = await exec("hc", ["send", address, text], { timeout: 180000 }).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
    let why = r.stderr || r.stdout;
    try { why = JSON.parse(why).error.message; } catch {}
    return { ...r, stderr: why };
  },
  rabbit: (at) => comment(at, "@coderabbitai review"),
  rebase: (at) => comment(at, "@dependabot rebase"),
  rerun: async (at, head) => {
    const runs = `${at.split("/pulls/")[0]}/actions/runs`;
    const found = await gh(`${runs}?head_sha=${head}&per_page=100`, "--jq", '.workflow_runs[] | select(.conclusion == "failure" or .conclusion == "timed_out" or .conclusion == "cancelled") | .id');
    if (found.code !== 0) return found;
    const ids = found.stdout.split("\n").filter(Boolean);
    if (!ids.length) return { code: 1, stderr: "the failed check isn't a GitHub Actions run" };
    const all = await Promise.all(ids.map((id) => gh("-X", "POST", `${runs}/${id}/rerun-failed-jobs`)));
    return all.find((r) => r.code !== 0) ?? all[0];
  },
  approve: (at, head) => gh("-X", "POST", `${at}/reviews`, "-f", "event=APPROVE", "-f", `commit_id=${head}`),
  merge: (at, head, method) => gh("-X", "PUT", `${at}/merge`, "-f", `sha=${head}`, "-f", `merge_method=${method}`),
  // GitHub may take a moment to count the approval.
  both: async (at, head, method, cx, say) => {
    let r = await ACTS.approve(at, head);
    if (r.code !== 0) return r;
    say("Merging");
    for (let i = 0; i < TRIES; i++) {
      if (i) await cx.sleep(COUNTED_MS);
      r = await ACTS.merge(at, head, method);
      if (r.code === 0) break;
    }
    return { ...r, approved: true };
  },
};

// Does one of ACTS to a pull request at `head`, the commit the list showed. One that changed since is left alone, for
// you to look at again. `how` is the way to merge it, or the agent to ask.
export function act(n, kind, head, how) {
  if (GITHUB.acting.has(n.id)) return;
  const say = (now) => { GITHUB.acting.set(n.id, { name: `${n.repo.split("/").pop()} #${n.number}`, step: "busy", now }); GITHUB.turn++; };
  GITHUB.declined = null;
  say(said(kind, how)[0]);
  later(async (cx) => {
    if (!(await send(cx, n, kind, head, how, say))) return;
    await cx.sleep(DONE_MS);
    await finish(n, kind);
  });
}

async function send(cx, n, kind, head, how, say) {
  const at = `repos/${n.repo}/pulls/${n.number}`;
  const now = await gh(at, "--jq", '"\\(.state) \\(.head.sha)"');
  const [state, sha] = String(now.stdout ?? "").trim().split(" ");
  let can = `can't ${said(kind, how)[2]}`;
  let why = now.code !== 0 ? failure(now) : state !== "open" ? "it is closed" : sha !== head ? "it has new commits since you looked" : null;
  if (!why) {
    const r = await Promise.resolve(ACTS[kind](at, head, how, cx, say)).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
    if (r.code !== 0) why = failure(r);
    if (r.approved) can = "approved, but can't merge";
  }
  if (why) GITHUB.declined = `${can} ${n.repo.split("/").pop()} #${n.number}: ${why}`;
  if (why) GITHUB.acting.delete(n.id); else GITHUB.acting.set(n.id, { ...GITHUB.acting.get(n.id), step: "done", now: said(kind, how)[1] });
  GITHUB.turn++;
  await refresh(n, true);
  return !why;
}

// Asked for this recently, so the button for it stays away: kind and commit → when.
const asked = new Map();
const ASKED_MS = 10 * 60000;
const askKey = (n, kind) => `${kind} ${n.repo} ${n.number} ${n.head}`;
export const toAsk = (n) => (n.more ?? []).filter((kind) => Date.now() - (asked.get(askKey(n, kind)) ?? 0) > ASKED_MS);

// Takes a pull request off the list once you are done with it. One that you can now merge stays, as
// does one that you asked something for.
async function finish(n, kind) {
  if (latest(n).unsure) await refresh(n, true);
  if (["look", "rabbit", "rebase", "rerun"].includes(kind)) asked.set(askKey(n, kind), Date.now());
  else if (!n.read && (kind !== "approve" || !latest(n).merge)) await markRead(n.id);
  GITHUB.acting.delete(n.id);
  GITHUB.turn++;
}

export async function markAllRead(ids) {
  const queue = [...ids];
  await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) if (!(await markRead(queue.shift()))) queue.length = 0; }));
}
