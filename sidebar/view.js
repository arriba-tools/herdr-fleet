// The sidebar's list choices, ordering and pull requests. No Herdr imports, so node can test it.
export const SORTS = [
  { id: "listed", label: "Listed", dir: "asc", dirs: { asc: "Top to bottom", desc: "Bottom to top" } },
  { id: "status", label: "Status", dir: "desc", dirs: { desc: "Needs you first", asc: "Idle first" } },
  { id: "recent", label: "Recent", dir: "desc", dirs: { desc: "Newest first", asc: "Oldest first" } },
  { id: "name", label: "Name", dir: "asc", dirs: { asc: "A to Z", desc: "Z to A" } },
];
export const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
export const GROUP_RANK = { blocked: 4, done: 3, working: 2, recent: 1.5, idle: 1 };
export const RECENT_IDLE = 4 * 3600000;

// The machine in an address such as "box/t5"; null for this computer.
export const machineOf = (address) => (address.includes("/") ? address.split("/")[0] : null);

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

export function viewOf(saved, foldedByLayout = false) {
  const s = saved && typeof saved === "object" ? saved : {};
  return {
    sort: pick(s.sort, SORTS.map((x) => x.id), "listed"),
    dir: Object.fromEntries(SORTS.map((x) => [x.id, pick(s.dir?.[x.id], ["asc", "desc"], x.dir)])),
    idle: pick(s.idle, ["show", "hide"], "show"),
    helpers: pick(s.helpers, ["show", "fold"], foldedByLayout ? "fold" : "show"),
  };
}

// An idle agent that stopped within 4 hours moves to its own group, "recent".
export function markRecent(items, now, sinceOf, within = RECENT_IDLE) {
  for (const i of items) {
    const since = sinceOf(i.agent);
    if ((i.state ?? "idle") === "idle" && since > 0 && now - since < within) i.state = "recent";
  }
  return items;
}

// items: [{agent, state}], state counting the agent's helpers. at.group keeps a status group's
// agents together; within it the chosen sort, then for Status the newest change first, and ties
// keep Herdr's order. Hiding idle agents keeps focused and pinned ones.
export function arrangeAgents(items, view, at) {
  const kept = view.idle === "hide" ? items.filter((i) => i.state !== "idle" || i.agent.focused || i.agent.pinned) : items;
  const sign = view.dir[view.sort] === "desc" ? -1 : 1;
  const by = {
    listed: (x, y) => at.index(x.agent) - at.index(y.agent),
    status: (x, y) => (RANK[x.state] ?? 0) - (RANK[y.state] ?? 0),
    recent: (x, y) => at.changed(x.agent) - at.changed(y.agent),
    name: (x, y) => at.name(x.agent).localeCompare(at.name(y.agent), undefined, { numeric: true, sensitivity: "base" }),
  }[view.sort];
  const then = view.sort === "status" ? (x, y) => at.changed(y.agent) - at.changed(x.agent) : () => 0;
  return kept.map((item, n) => ({ item, n }))
    .sort((x, y) => at.group(x.item) - at.group(y.item) || sign * by(x.item, y.item) || then(x.item, y.item) || x.n - y.n)
    .map(({ item }) => item);
}

export const ago = (ms) => (ms < 60000 ? "now" : ms < 3600000 ? `${Math.floor(ms / 60000)}m` : ms < 86400000 ? `${Math.floor(ms / 3600000)}h` : `${Math.floor(ms / 86400000)}d`);

const SHOWN = { output: 30, links: 60, folders: 5 };
export const ACROSS = 3, IN_VIEW = 2 * ACROSS; // the outputs in a row, and those seen whole before scrolling
const OUTPUT = /\.(png|jpe?g|gif|webp|svg|pdf|html?|mp4|mov|webm|mp3|wav|m4a)$/i;
const VIDEO = /\.(mp4|mov|webm)$/i;
const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i;
const slashes = (path) => path.replace(/\\/g, "/");
const parent = (path) => path.slice(0, path.lastIndexOf("/")) || "/";
const base = (path) => path.slice(path.lastIndexOf("/") + 1);

// A folder's path, from the agent's own folder or home, keeping the end of a long one.
export function shortPath(path, home, cwd, most = 38) {
  if (path === cwd) return ".";
  if (cwd && path.startsWith(`${cwd}/`)) path = path.slice(cwd.length + 1);
  else if (path === home || path.startsWith(`${home}/`)) path = `~${path.slice(home.length)}`;
  if (path.length <= most) return path;
  const end = path.slice(-most);
  return `…${end.includes("/") ? end.slice(end.indexOf("/")) : end}`;
}

const GITHUB_PARTS = { pull: ["pull-request", "#"], issues: ["issue", "#"], discussions: ["link", "#"], commit: ["link", ""], compare: ["link", ""] };

// How to list a link: its icon, a short name, and what it was called or where it is.
export function linkOf({ url, at, label = "" }) {
  const [, host, path] = url.match(/^https?:\/\/(?:www\.)?([^/?#]+)([^?#]*)/) ?? [, url, ""];
  const parts = path.split("/").filter(Boolean);
  const words = label.replace(/[`*]/g, "").trim();
  const as = (icon, name, where) => ({ url, at, icon, name, where: words && !name.includes(words) ? words : where });
  if (host === "github.com" && parts.length >= 2) {
    const [owner, repo, kind, id] = parts;
    if (kind === "releases") return as("release", `${repo} ${parts[4] ?? "releases"}`, "release");
    if (kind === "actions") return as("link", `${repo} run`, "GitHub Actions");
    const [icon, sign] = GITHUB_PARTS[kind] ?? [];
    if (icon && id) return as(icon, `${repo} ${sign}${/^[0-9a-f]{40}$/.test(id) ? id.slice(0, 7) : id}`, kind === "pull" ? "pull request" : kind === "issues" ? "issue" : kind);
    return as("link", parts.length === 2 ? repo : decodeURIComponent(parts.at(-1)), `${owner}/${repo}`);
  }
  if (host === "gist.github.com" && parts.length) return as("link", `gist ${parts.at(-1).slice(0, 7)}`, "gist");
  if (/^(gist|raw)\.githubusercontent\.com$/.test(host) && parts.length) return as("link", decodeURIComponent(parts.at(-1)), host.startsWith("gist") ? "gist" : parts.slice(0, 2).join("/"));
  if (/(^|\.)(atlassian\.net|jira\.com)$/.test(host) && parts[0] === "browse" && parts[1]) return as("jira", parts[1], "Jira issue");
  return as("link", host, path === "/" ? "" : path);
}

const LOCAL = /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/;

// A pull request or issue, whichever of its tabs a link goes to.
const THREAD = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/(?:pull|issues)\/(\d+)/;
export const isThread = (page) => THREAD.test(page);

// One GraphQL query for the titles and states of these pull requests and issues.
export const threadsQuery = (pages) => `query { ${pages.map((page, i) => {
  const [, owner, name, number] = page.match(THREAD);
  return `n${i}: repository(owner: "${owner}", name: "${name}") { issueOrPullRequest(number: ${number}) { ... on Issue { title issueState: state } ... on PullRequest { title state isDraft reviewDecision commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } } } }`;
}).join(" ")} }`;

// `color` is one of the theme's.
export const THREAD_STATES = {
  failing: { color: "blocked", text: "CI failing" }, changes: { color: "blocked", text: "changes requested" }, running: { color: "working", text: "CI running" },
  passed: { color: "ansi2", text: "CI passed" }, open: { color: "ansi2", text: "open" }, merged: { color: "ansi5", text: "merged" }, closed: { color: "dim", text: "closed" },
};

function threadState(p) {
  const state = p.issueState ?? p.state;
  if (state !== "OPEN") return state === "MERGED" ? "merged" : "closed";
  const checks = p.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state;
  if (checks === "FAILURE" || checks === "ERROR") return "failing";
  if (p.reviewDecision === "CHANGES_REQUESTED") return "changes";
  return checks === "PENDING" || checks === "EXPECTED" ? "running" : checks === "SUCCESS" ? "passed" : "open";
}

// Its answer as each page's { title, state, draft }, or {} where GitHub has none; null without an answer.
export function parseThreads(stdout, pages) {
  try {
    const { data } = JSON.parse(stdout);
    return data ? pages.map((_, i) => data[`n${i}`]?.issueOrPullRequest).map((p) => (p ? { title: p.title, state: threadState(p), draft: Boolean(p.isDraft) } : {})) : null;
  } catch { return null; }
}

// One of each page, the newest link to it. A machine's own pages can't be opened from another one.
function linksOf(list, remote) {
  const pages = new Map();
  for (const link of list) {
    const page = link.url.match(THREAD)?.[0] ?? link.url.replace(/#.*$/, "").replace(/\/$/, "");
    if (!pages.has(page) && !(remote && LOCAL.test(link.url))) pages.set(page, { ...linkOf(link), page });
  }
  return [...pages.values()];
}

// What wrote.py printed, as the agent's own folder and the output, links and folders to list, newest
// first; null when there is nothing.
export function parseWrote(stdout, agentFolder, remote = false) {
  let j;
  try { j = JSON.parse(String(stdout ?? "").trim().split("\n").pop()); } catch { return null; }
  const links = linksOf(j?.links ?? [], remote);
  if (!j?.files?.length && !links.length) return null;
  const home = slashes(j.home), cwd = agentFolder === j.home ? null : slashes(agentFolder ?? "");
  const scratch = j.scratch.map(slashes);
  const folders = new Set(), output = new Map();
  for (const f of j.files) {
    const path = slashes(f.path), name = base(path);
    const pad = scratch.find((s) => path.startsWith(`${s}/`));
    folders.add(pad ?? parent(path));
    const one = name.replace(PICTURE, ""); // a chart's SVG and PNG are one output
    if (OUTPUT.test(name) && !output.has(one)) output.set(one, { path, name, where: pad ? "scratchpad" : shortPath(parent(path), home, cwd), at: f.at });
  }
  const outputs = [...output.values()], video = outputs.findIndex((f) => VIDEO.test(f.name));
  if (video >= IN_VIEW) outputs.splice(IN_VIEW - 1, 0, ...outputs.splice(video, 1)); // its frames would crowd it out
  const first = (list, n) => ({ items: list.slice(0, n), more: Math.max(0, list.length - n) });
  return { root: slashes(agentFolder || j.home), output: first(outputs, SHOWN.output), links: first(links, SHOWN.links), folders: first([...folders].map((path) => ({ path, name: base(path) || "/" })), SHOWN.folders) };
}

// A preview's size when it fills a tile's width; a tall one shows its top.
export const fit = ({ w, h }, width) => ({ w: width, h: Math.round((h * width) / w) });
