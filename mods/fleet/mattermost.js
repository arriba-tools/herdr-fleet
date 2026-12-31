import { appHome, exec, setShared, shared, window } from "herdr";
import { writeFile } from "fs/promises";
import { channelNotice, needsName, unreadChannels } from "./model.js";

const EVERY = 2 * 60000, STUCK_MS = 60000, TEAMS_EVERY = 3600000;
const POSTS = 60; // read of each channel, newest first
const CHANNELS = 30; // with unread messages to read at most

// signedOut asks for a sign-in; url is the server you signed in to last, null when there never was one.
export const MATTERMOST = { list: null, url: null, me: null, error: null, why: null, refused: null, signedOut: false, turn: 0 };
let started = 0, busy = 0;
let session = null; // { url, token, me, teams, teamsAt }
const names = new Map(); // user id → username
const posts = new Map(); // channel id → { key, notice }
const read = new Map(); // channel id → the last message's time when it was marked read here

const script = (...args) => exec("bash", [`${appHome()}/mods/fleet/mattermost.sh`, ...args], { timeout: 45000 });
const SIGNED_OUT = "signed out";

async function api(path, body) {
  const r = await fetch(`${session.url}/api/v4/${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${session.token}`, "X-Requested-With": "XMLHttpRequest" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (r.status === 401) throw new Error(SIGNED_OUT);
  if (!r.ok) throw new Error(`${path.split("?")[0]} answered ${r.status}`);
  return r.json();
}

async function open() {
  const r = await script("session");
  const [url, token] = r.stdout.trim().split("\n");
  if (r.code !== 0 || !token) return false;
  session = { url, token, teamsAt: 0 };
  setShared("fleet.mattermost", { ...shared("fleet.mattermost"), url });
  return true;
}

async function fetchUnread() {
  if (!session && !(await open())) {
    if (shared("fleet.mattermost")?.url) throw new Error(SIGNED_OUT);
    return;
  }
  if (Date.now() - session.teamsAt > TEAMS_EVERY) {
    [session.me, session.teams] = await Promise.all([api("users/me"), api("users/me/teams")]);
    session.teamsAt = Date.now();
    if (!shared("fleet.mattermost")?.login) setShared("fleet.mattermost", { ...shared("fleet.mattermost"), login: session.me.username });
  }
  const [channels, members] = await Promise.all([api("users/me/channels"), api("users/me/channel_members?page=0&per_page=200")]);
  const unread = unreadChannels(channels, members).slice(0, CHANNELS);
  await Promise.all(unread.filter((c) => posts.get(c.id)?.key !== c.key).map(async (c) => {
    const { posts: found } = await api(`channels/${c.id}/posts?per_page=${POSTS}`);
    const news = Object.values(found).filter((p) => p.create_at > c.seen && !p.delete_at && p.user_id !== session.me.id);
    const unknown = needsName(c, news, session.me).filter((id) => !names.has(id));
    if (unknown.length) for (const u of await api("users/ids", unknown)) names.set(u.id, u.username);
    posts.set(c.id, { key: c.key, notice: channelNotice(c, news, { ...session, names }) });
  }));
  const ids = new Set(unread.map((c) => c.id));
  for (const id of posts.keys()) if (!ids.has(id)) posts.delete(id);
  for (const id of read.keys()) if (!ids.has(id)) read.delete(id);
  const list = unread.map((c) => posts.get(c.id).notice).filter((n) => n && !(read.get(n.channel) >= n.at)).sort((a, b) => b.at - a.at);
  Object.assign(MATTERMOST, { list, me: session.me.username, error: null, why: null, signedOut: false });
}

export async function readMattermost(now = false) {
  if (!now && (Date.now() - started < EVERY - 5000 || window()?.visible === false) || Date.now() - busy < STUCK_MS) return;
  started = busy = Date.now();
  MATTERMOST.url = shared("fleet.mattermost")?.url ?? null;
  try { await fetchUnread(); } catch (e) {
    const why = String(e?.message ?? e).split("\n")[0];
    const signedOut = why === SIGNED_OUT;
    if (signedOut) session = null;
    Object.assign(MATTERMOST, { signedOut, error: signedOut ? "signed out; click to sign in" : "can't reach Mattermost", why: signedOut ? null : why, ...(signedOut ? { list: null, refused: null } : {}) });
  }
  MATTERMOST.url = shared("fleet.mattermost")?.url ?? null;
  busy = 0;
  MATTERMOST.turn++;
}

// Marks channels read there too. One that fails comes back, and MATTERMOST.refused says why.
export async function markChannelsRead(items) {
  for (const n of items) read.set(n.channel, n.at);
  const hide = () => { if (MATTERMOST.list) MATTERMOST.list = MATTERMOST.list.filter((n) => !(read.get(n.channel) >= n.at)); MATTERMOST.turn++; };
  hide();
  MATTERMOST.refused = null;
  await Promise.all(items.map(async (n) => {
    try { await api("channels/members/me/view", { channel_id: n.channel }); } catch (e) { read.delete(n.channel); MATTERMOST.refused = String(e?.message ?? e); }
  }));
  if (MATTERMOST.refused) await readMattermost(true);
}

// Signs in, or returns why not. The password goes to curl through a pipe that only you can open, so it
// is never in a file or a process list.
export async function signIn(server, login, password, code) {
  const url = server.trim().match(/^(https:\/\/|http:\/\/localhost)[^/\s]*/)?.[0];
  if (!url) return "the server's address starts with https://";
  try { if (!(await fetch(`${url}/api/v4/system/ping`)).ok) return `no Mattermost server answers at ${url}`; } catch { return `no Mattermost server answers at ${url}`; }
  const made = await script("pipe", appHome());
  const dir = made.stdout.trim();
  if (made.code !== 0 || !dir) return made.stderr.trim() || "could not make a pipe";
  const done = script("login", url, dir);
  const [r] = await Promise.all([done, writeFile(`${dir}/pipe`, JSON.stringify({ login_id: login.trim(), password, token: code.trim() })).catch(() => {})]);
  if (r.code !== 0) {
    try { return JSON.parse(r.stderr.trim()).message; } catch { return r.stderr.trim().split("\n")[0] || "could not sign in"; }
  }
  setShared("fleet.mattermost", { url, login: login.trim() });
  session = null;
  busy = 0;
  posts.clear();
  await readMattermost(true);
  return MATTERMOST.error;
}

export async function signOut() {
  await script("logout").catch(() => {});
  session = null;
  setShared("fleet.mattermost", { login: shared("fleet.mattermost")?.login });
  Object.assign(MATTERMOST, { list: null, url: null, me: null, error: null, why: null, refused: null, signedOut: false });
  MATTERMOST.turn++;
}
