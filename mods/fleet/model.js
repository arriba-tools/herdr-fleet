// No Herdr imports here, so node can test it.

const URGENCY = { blocked: 0, error: 1, working: 2, done: 3, idle: 4 };
const SHELLS = new Set(["sh", "bash", "zsh", "fish", "nu", "dash", "ksh", "tcsh", "pwsh", "powershell", "cmd", "login"]);

export const machineOf = (address) => (String(address).includes("/") ? String(address).split("/")[0] : null);

export const basename = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "~";

const bare = (name) => basename(name).toLowerCase().replace(/\.exe$/, "").replace(/^-/, "");

// An agent reports a status; a program is anything else in the foreground; a shell waits at its prompt.
export function kind(t) {
  if (t.program?.agent || t.status) return "agent";
  if (!t.program?.shell) return "program";
  const fg = t.foreground;
  return fg?.name && !SHELLS.has(bare(fg.name)) ? "program" : "shell";
}

export function row(t, k = kind(t)) {
  const fg = t.foreground;
  const command = k === "program" ? (fg?.argv?.length ? [basename(fg.argv[0]), ...fg.argv.slice(1)].join(" ") : t.program?.name) : null;
  return {
    address: t.address,
    kind: k,
    label: k === "program" ? command || t.title || t.address : t.name || t.title?.trim() || t.labels?.where || basename(fg?.cwd ?? t.cwd),
    status: k === "agent" ? t.status || "idle" : null,
    msg: t.report?.msg ?? null,
    since: k === "agent" ? t.status_ms ?? null : null,
    folder: basename(fg?.cwd ?? t.cwd),
    app: t.program?.name ?? null,
    parent: t.parent ?? null,
    task: t.labels?.task ?? null,
    role: t.labels?.role ?? null,
  };
}

const byUrgency = (a, b) => (URGENCY[a.status] ?? 5) - (URGENCY[b.status] ?? 5) || (b.since ?? 0) - (a.since ?? 0);

// One entry per machine in `list` (null is this computer), in that order, with its live terminals.
export function fleet(list, terms) {
  const by = new Map(list.map((m) => [m.name, { ...m, agents: [], programs: [], shells: 0 }]));
  for (const t of terms) {
    if (t.state !== "live") continue;
    const m = by.get(machineOf(t.address));
    if (!m) continue;
    const k = kind(t);
    if (k === "shell") m.shells++;
    else (k === "agent" ? m.agents : m.programs).push(row(t, k));
  }
  for (const m of by.values()) m.agents.sort(byUrgency);
  return [...by.values()];
}

const DONE_FOLDS_AFTER = 12 * 3600 * 1000;

export const resting = (a, now = Date.now()) =>
  a.status === "idle" || (a.status === "done" && a.since != null && now - a.since > DONE_FOLDS_AFTER);

export function counts(agents) {
  const n = { blocked: 0, error: 0, working: 0, done: 0, idle: 0 };
  for (const a of agents) if (a.status in n) n[a.status]++;
  return n;
}

export function age(ms, now = Date.now()) {
  if (!ms) return "";
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

// The sampler prints wait-arriba's JSON, then "LOAD" and the load averages where the system has them.
export function splitPrint(stdout) {
  const i = stdout.lastIndexOf("\nLOAD");
  const load = i < 0 ? null : stdout.slice(i).match(/LOAD\D*?(\d+(?:\.\d+)?)/);
  return { json: JSON.parse(i < 0 ? stdout : stdout.slice(0, i)), load: load ? Number(load[1]) : null };
}

// wait-arriba print --json, as one value per CPU (cores list their CPUs in order).
export function cpuSample(j, at = Date.now(), load = null) {
  const cores = (j?.cores ?? []).flatMap((c) => (c.busy_percent ?? []).map((busy) => ({ busy, efficiency: c.kind === "efficiency" })));
  return {
    at,
    busy: j?.cpu?.busy_percent ?? null,
    cpus: j?.cpu?.cpus ?? cores.length,
    cores,
    mem: j?.memory?.used_percent ?? null,
    load,
  };
}

export const SETTINGS = [
  { key: "sort", label: "Sort machines", default: "listed", choices: [["listed", "hc order"], ["cpu", "CPU"], ["load", "Load/CPU"], ["name", "Name"]] },
  { key: "dir", label: "Direction", choices: [["desc", "Descending"], ["asc", "Ascending"]] },
  { key: "every", label: "Refresh CPU", default: 10, choices: [[5, "5 s"], [10, "10 s"], [30, "30 s"]] },
  { key: "resting", label: "Resting agents", default: "fold", choices: [["fold", "Fold"], ["show", "Show"]] },
  { key: "offline", label: "Offline machines", default: "show", choices: [["show", "Show"], ["hide", "Hide"]] },
];

// Each sort keeps its own direction.
const DIRECTIONS = { listed: "asc", cpu: "desc", load: "desc", name: "asc" };

export function settings(saved) {
  const out = {};
  for (const s of SETTINGS) {
    if (s.key === "dir") continue;
    out[s.key] = s.choices.some(([v]) => v === saved?.[s.key]) ? saved[s.key] : s.default;
  }
  out.dir = {};
  for (const [k, d] of Object.entries(DIRECTIONS)) out.dir[k] = ["asc", "desc"].includes(saved?.dir?.[k]) ? saved.dir[k] : d;
  return out;
}

// Coarse on purpose, so machines that are about as busy don't keep swapping places.
export function busyness(history, last) {
  const h = (history ?? []).slice(-3).filter((v) => v != null);
  return {
    cpu: h.length ? Math.round(h.reduce((a, b) => a + b, 0) / h.length / 5) * 5 : null,
    load: last?.load != null && last.cpus ? Math.round((last.load / last.cpus) * 10) / 10 : null,
  };
}

// Machines with no reading go last either way; ties keep the listed order.
export function order(cards, sort, dir, stat, nameOf) {
  const sign = dir === "desc" ? -1 : 1;
  if (sort === "name") return [...cards].sort((a, b) => sign * nameOf(a).localeCompare(nameOf(b)));
  if (sort !== "cpu" && sort !== "load") return sign < 0 ? [...cards].reverse() : cards;
  const keyed = cards.map((m, i) => ({ m, i, k: stat(m)?.[sort] ?? null }));
  keyed.sort((a, b) => (a.k == null) - (b.k == null) || sign * ((a.k ?? 0) - (b.k ?? 0)) || a.i - b.i);
  return keyed.map((x) => x.m);
}

// Cards into columns, each to the shortest so far, by a rough height in rows.
export function columns(cards, n, height) {
  const cols = Array.from({ length: Math.max(1, n) }, () => ({ h: 0, cards: [] }));
  for (const c of cards) {
    const col = cols.reduce((a, b) => (b.h < a.h ? b : a));
    col.cards.push(c);
    col.h += height(c);
  }
  return cols.map((c) => c.cards);
}
