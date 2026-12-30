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

// A folder's GitHub repos, the one its pull requests go to first, and the names its branch has there.
export function parseRepo(branch, config) {
  const rank = { upstream: 0, origin: 1 };
  const remotes = [...String(config ?? "").matchAll(/^remote\.(\S+)\.url .*[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/gm)]
    .sort((x, y) => (rank[x[1]] ?? 2) - (rank[y[1]] ?? 2));
  const name = String(branch ?? "").trim();
  const tracked = [...String(config ?? "").matchAll(/^branch\.(.+)\.merge refs\/heads\/(\S+)$/gm)].find((m) => m[1] === name)?.[2];
  return { repos: [...new Set(remotes.map((m) => m[2].toLowerCase()))], heads: [...new Set([name, tracked])].filter(Boolean) };
}

const FIELDS = "number title url state isDraft reviewDecision headRefName headRepository { nameWithOwner } repository { nameWithOwner } commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }";

// Your open pull requests, plus the ones agents name: [{repo, number}].
export function pullQuery(named) {
  const extra = named.map(({ repo, number }, i) => {
    const [owner, name] = repo.split("/");
    return `p${i}: repository(owner: "${owner}", name: "${name}") { pullRequest(number: ${number}) { ${FIELDS} } }`;
  });
  return `query { viewer { pullRequests(states: OPEN, first: 100, orderBy: {field: UPDATED_AT, direction: DESC}) { nodes { ${FIELDS} } } } ${extra.join(" ")} }`;
}

export function parsePulls(stdout) {
  let data;
  try { data = JSON.parse(String(stdout ?? "")).data; } catch { return null; }
  const mine = data?.viewer?.pullRequests?.nodes;
  if (!Array.isArray(mine)) return null;
  const named = Object.entries(data).filter(([key]) => /^p\d+$/.test(key)).map(([, r]) => r?.pullRequest);
  const byUrl = new Map([...mine, ...named].filter((p) => p?.state === "OPEN").map((p) => [p.url, p]));
  return [...byUrl.values()].map((p) => {
    const checks = p.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state;
    return {
      repo: p.repository.nameWithOwner.toLowerCase(), number: p.number, title: p.title, url: p.url, draft: p.isDraft,
      from: p.headRepository?.nameWithOwner.toLowerCase() ?? null, head: p.headRefName,
      state: checks === "FAILURE" || checks === "ERROR" ? "failing" : p.reviewDecision === "CHANGES_REQUESTED" ? "changes"
        : checks === "PENDING" || checks === "EXPECTED" ? "running" : checks === "SUCCESS" ? "passed" : "none",
    };
  });
}

export const PULL_STATES = {
  failing: { rank: 4, color: "blocked", text: "CI failing" },
  changes: { rank: 3, color: "blocked", text: "changes requested" },
  running: { rank: 2, color: "working", text: "CI running" },
  passed: { rank: 1, color: "ansi2", text: "CI passed" },
  none: { rank: 0, color: "dim", text: "no CI" },
};
export const worstPull = (pulls) => pulls.reduce((top, p) => (PULL_STATES[p.state].rank > PULL_STATES[top].rank ? p.state : top), "none");

const NAMED = /(?:([\w.-]+\/[\w.-]+)\s*)?(?:\bPR\s*#?(\d+)|\bPRs\s*(#?\d+(?:(?:\s*,\s*|\s+and\s+|\s*&\s*)+#?\d+)*)|\/pull\/(\d+)|#(\d+))/gi;

// Pull request numbers in an agent's title or task. `sure` ones say PR; a bare #12 may be an issue.
export function numbersIn(text) {
  return [...String(text ?? "").matchAll(NAMED)].flatMap(([, repo, one, many, link, bare]) =>
    (one ?? many ?? link ?? bare).match(/\d+/g).filter((n) => n.length < 8).map((n) => ({ repo: repo?.toLowerCase() ?? null, number: Number(n), sure: !bare })));
}

const says = (text, repo) => text.toLowerCase().split(/[^\w.-]+/).includes(repo.split("/")[1]);

// The pull requests one agent and its helpers are on. work: [{ texts, repos, heads }].
export function pullsOf(work, pulls) {
  return pulls.filter((p) => work.some(({ texts, repos, heads }) =>
    (heads.includes(p.head) && repos.includes(p.from)) || texts.some((text) => numbersIn(text).some((n) =>
      n.number === p.number && (n.repo ? n.repo === p.repo : repos.includes(p.repo) || says(text, p.repo))))));
}

// Pull requests named by agents that aren't in the list, to ask GitHub for.
export function missingPulls(work, pulls) {
  const known = new Set(pulls.map((p) => `${p.repo}#${p.number}`));
  const out = new Map();
  for (const { texts, repos } of work) {
    for (const { repo, number, sure } of texts.flatMap(numbersIn)) {
      const at = repo ?? repos[0];
      if (sure && at && !known.has(`${at}#${number}`)) out.set(`${at}#${number}`, { repo: at, number });
    }
  }
  return [...out.values()].slice(0, 20);
}

export const ago = (ms) => (ms < 60000 ? "now" : ms < 3600000 ? `${Math.floor(ms / 60000)}m` : ms < 86400000 ? `${Math.floor(ms / 3600000)}h` : `${Math.floor(ms / 86400000)}d`);

const SHOWN = { output: 6, links: 5, folders: 5 };
const OUTPUT = /\.(png|jpe?g|gif|webp|svg|pdf|html?|mp4|mov|webm|mp3|wav|m4a)$/i;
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

// One of each page, the newest link to it. A machine's own pages can't be opened from another one.
function linksOf(list, remote) {
  const pages = new Map();
  for (const link of list) {
    const page = link.url.replace(/#.*$/, "").replace(/\/$/, "");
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
  const folders = new Map(), output = new Map();
  for (const f of j.files) {
    const path = slashes(f.path), name = base(path);
    const pad = scratch.find((s) => path.startsWith(`${s}/`));
    const folder = pad ?? parent(path);
    const known = folders.get(folder);
    if (known) known.count++;
    else folders.set(folder, { path: folder, name: base(folder) || "/", where: pad ? "temporary" : folder === cwd ? "its own folder" : shortPath(parent(folder), home, null), at: f.at, count: 1 });
    const one = name.replace(PICTURE, ""); // a chart's SVG and PNG are one output
    if (OUTPUT.test(name) && !output.has(one)) output.set(one, { path, name, where: pad ? "scratchpad" : shortPath(parent(path), home, cwd), at: f.at });
  }
  const first = (list, n) => ({ items: list.slice(0, n), more: Math.max(0, list.length - n) });
  return { root: slashes(agentFolder || j.home), output: first([...output.values()], SHOWN.output), links: first(links, SHOWN.links), folders: first([...folders.values()], SHOWN.folders) };
}

// A preview's size when it fills a tile's width; a tall one shows its top.
export const fit = ({ w, h }, width) => ({ w: width, h: Math.round((h * width) / w) });
