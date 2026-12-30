import { exec } from "herdr";
import { parseNotifications, parseThreads, threadsQuery } from "./model.js";

export const GITHUB_EVERY = 60000;
// turn counts changes, for the bar and the list to follow.
export const GITHUB = { list: null, at: 0, error: null, refused: null, turn: 0 };
let started = 0;
// Threads marked read here, kept out until GitHub's list catches up.
const read = new Map();

// What each thread holds, by its id and last change.
const threads = new Map();
const threadKey = (n) => `${n.id}@${n.at}`;
const withThreads = (list) => list.map((n) => ({ ...n, ...threads.get(threadKey(n)) }));
const BATCH = 8;

// Reads the threads not read yet. Large queries are slow, so it asks for a few threads at a time.
async function readThreads() {
  const keep = new Set(GITHUB.list.map(threadKey));
  for (const key of threads.keys()) if (!keep.has(key)) threads.delete(key);
  const wanted = GITHUB.list.filter((n) => n.number && !threads.has(threadKey(n)));
  const batches = [];
  for (let i = 0; i < wanted.length; i += BATCH) batches.push(wanted.slice(i, i + BATCH));
  await Promise.all(batches.map(async (items) => {
    // gh fails when one thread can't be read, but still prints the rest.
    const r = await exec("gh", ["api", "graphql", "-f", `query=${threadsQuery(items)}`], { timeout: 30000 }).catch(() => null);
    const found = parseThreads(r?.stdout, items);
    if (!found) return;
    items.forEach((n, i) => threads.set(threadKey(n), found[i]));
    GITHUB.list = withThreads(GITHUB.list);
    GITHUB.turn++;
  }));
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

// Hides the thread at once; if GitHub refuses, it comes back and GITHUB.refused says why.
export async function markRead(id) {
  read.set(id, Date.now());
  const gone = GITHUB.list?.find((n) => n.id === id);
  if (GITHUB.list) GITHUB.list = GITHUB.list.filter((n) => n.id !== id);
  GITHUB.turn++;
  let r;
  try { r = await exec("gh", ["api", "-X", "PATCH", `notifications/threads/${id}`], { timeout: 30000 }); } catch (e) { r = { code: 1, stderr: String(e?.message ?? e) }; }
  GITHUB.turn++;
  if (r.code === 0) { GITHUB.refused = null; return true; }
  read.delete(id);
  if (gone && GITHUB.list && !GITHUB.list.some((n) => n.id === id)) GITHUB.list = [gone, ...GITHUB.list].sort((a, b) => b.at - a.at);
  const text = `${r.stderr ?? ""}\n${r.stdout ?? ""}`;
  GITHUB.refused = /notifications" scope/.test(text) ? "gh auth refresh -h github.com -s notifications" : text.trim().split("\n")[0] || "gh failed";
  return false;
}

export async function markAllRead(ids) {
  const queue = [...ids];
  await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) if (!(await markRead(queue.shift()))) queue.length = 0; }));
}
