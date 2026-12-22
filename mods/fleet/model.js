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

// wait-arriba print --json, as one value per CPU (cores list their CPUs in order).
export function cpuSample(j, at = Date.now()) {
  const cores = (j?.cores ?? []).flatMap((c) => (c.busy_percent ?? []).map((busy) => ({ busy, efficiency: c.kind === "efficiency" })));
  return {
    at,
    busy: j?.cpu?.busy_percent ?? null,
    cpus: j?.cpu?.cpus ?? cores.length,
    cores,
    mem: j?.memory?.used_percent ?? null,
  };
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
