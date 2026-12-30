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
