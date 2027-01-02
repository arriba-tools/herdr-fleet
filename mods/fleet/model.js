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
    pids: [t.pid, t.foreground?.pid].filter(Boolean),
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

export const resting = (a) => a.status === "idle" || a.status === "done";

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

const ETIME = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/;

// ps's elapsed time, [[dd-]hh:]mm:ss, in seconds.
export function etime(text) {
  const m = ETIME.exec(text ?? "");
  return m ? (Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 3600 + Number(m[3]) * 60 + Number(m[4]) : null;
}

const SWITCHES = new Set(["--existing", "--full", "--system", "--json", "--any", "--gone", "--started", "--healthy", "--changed", "--pcore"]);
const PATTERNS = new Set(["-p", "--pattern", "--match", "--name", "--while-proc"]);

// What a wait is for: its argument that belongs to no option. ps drops the quotes, so words after a
// pattern may be the rest of it, and only the last of them can be the argument.
function waitTarget(args) {
  if (args[0] && !args[0].startsWith("-")) return args[0];
  const end = args.indexOf("--");
  let flag = null, spare = null, unsure = null;
  for (const arg of end < 0 ? args : args.slice(0, end)) {
    if (arg.startsWith("-")) flag = { name: arg, value: SWITCHES.has(arg) || arg.includes("=") };
    else if (flag && !flag.value) flag.value = true;
    else if (PATTERNS.has(flag?.name)) unsure = arg;
    else spare ??= arg;
  }
  return spare ?? unsure;
}

// One line about a running wait-arriba: the processes it runs under, nearest first, then its
// `ps -o etime=,args=`.
export function parseWait(line) {
  const [under, elapsed, , check, ...args] = String(line).trim().split(/\s+/);
  if (!check) return null;
  const flag = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] ?? null : null; };
  const target = waitTarget(args), end = args.indexOf("--");
  return { parents: under.split(",").map(Number).filter(Boolean), secs: etime(elapsed), check, on: flag("--on"), timeout: flag("--timeout"), target: target && (check === "log" || check === "file") ? basename(target) : target, then: end < 0 ? null : args.slice(end + 1).join(" ") || null, command: ["wait-arriba", check, ...args].join(" ") };
}

const WAITS_FOR = { log: "", file: "", http: "", pid: "process", proc: "process", unit: "", docker: "container", mem: "memory", cpu: "CPU", gpu: "GPU", disk: "disk space", battery: "the battery", idle: "an idle machine", cores: "idle cores" };
export const waitLabel = ({ check, target }) => [WAITS_FOR[check] ?? check, target].filter(Boolean).join(" ");

const UNITS = { ms: 0.001, s: 1, m: 60, h: 3600, d: 86400, w: 604800 };
// Seconds in one of wait-arriba's durations, such as 90, 9m30s or 1.5h.
export function duration(text) {
  if (!/^(\d+(\.\d+)?(ms|[smhdw])?)+$/.test(text ?? "")) return null;
  return [...text.matchAll(/(\d+(?:\.\d+)?)(ms|[smhdw])?/g)].reduce((sum, [, n, unit]) => sum + Number(n) * UNITS[unit ?? "s"], 0);
}

// How far a wait is toward its limit, from 0 to 1, and as text. No share without a limit.
export function waitProgress({ secs, timeout }) {
  const limit = duration(timeout);
  return limit ? { share: Math.min(1, (secs ?? 0) / limit), text: `${span(secs)} of ${span(limit)}` } : { share: null, text: span(secs) };
}

// The boost modes { ac, dc } of Windows' power plan in what powercfg prints, 0 being off; null without them.
export function readBoost(text) {
  const mode = (power) => String(text ?? "").match(new RegExp(`Current ${power} Power Setting Index: 0x([0-9a-f]+)`, "i"))?.[1];
  const ac = mode("AC"), dc = mode("DC");
  return ac ? { ac: parseInt(ac, 16), dc: parseInt(dc ?? ac, 16) } : null;
}

// The probe in cpu.js prints wait-arriba's JSON, then LOAD, TURBO, TOP, WAIT and UNIT lines, and Windows its
// boost modes instead of TURBO. A machine without the setting has no `turbo`.
export function parseProbe(stdout) {
  const text = String(stdout).replace(/\r/g, "");
  const i = text.search(/\nLOAD/);
  const out = { json: JSON.parse(i < 0 ? text : text.slice(0, i)), load: null, top: [], waits: [], units: [] };
  if (i < 0) return out;
  const boost = readBoost(text.slice(i));
  if (boost) Object.assign(out, { boost, turbo: boost.ac > 0 });
  for (const line of text.slice(i + 1).split("\n")) {
    const [tag, ...rest] = line.split(" ");
    if (tag === "LOAD") out.load = Number(line.match(/LOAD\D*?(\d+(?:\.\d+)?)/)?.[1] ?? NaN) || null;
    else if (tag === "TURBO") out.turbo = rest[0] === "1";
    else if (tag === "TOP") out.top.push({ cpu: Number(rest[0]), count: Number(rest[1]), name: rest.slice(2).join(" ") });
    else if (tag === "WAIT") { const w = parseWait(line.slice(5)); if (w) out.waits.push(w); }
    else if (tag === "UNIT") out.units.push({ secs: Number(rest[0]), id: rest[1].replace(/\.service$/, ""), command: rest.slice(2).join(" ") });
  }
  return out;
}

// A command line with each path cut to its last part: "/usr/bin/bash /x/y/chain.sh" reads "bash chain.sh".
export const brief = (command) => String(command ?? "").split(" ").map((w) => (w.includes("/") && !w.startsWith("-") ? basename(w.replace(/^["']|["']$/g, "")) : w)).join(" ");

export function span(secs) {
  if (secs == null) return "";
  if (secs < 60) return `${Math.round(secs)}s`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h`;
  return `${Math.floor(secs / 86400)}d`;
}

// Gives each wait to the agent that started it, by the agent's address in `agents`, the one that gives
// up first at the front. Without an agent nobody hears of its end, so it counts only when it runs a
// command then: those go in `rest`, to the machine they watch.
export function placeWaits(machines, samples) {
  const agents = new Map(), rest = new Map();
  const names = new Set(machines.map((m) => m.name));
  for (const [from, s] of samples) {
    const here = machines.find((m) => m.name === from)?.agents ?? [];
    for (const w of s?.waits ?? []) {
      const agent = w.parents.map((pid) => here.find((a) => a.pids.includes(pid))).find(Boolean);
      if (!agent && !w.then) continue;
      const [to, key] = agent ? [agents, agent.address] : [rest, w.on && names.has(w.on) ? w.on : from];
      to.set(key, [...(to.get(key) ?? []), { kind: "wait", ...w, from }]);
    }
  }
  const left = (w) => (duration(w.timeout) ?? Infinity) - (w.secs ?? 0);
  for (const list of agents.values()) list.sort((a, b) => left(a) - left(b));
  return { agents, rest };
}

// The systemd-run units on a machine and the waits left to it, longest first.
export const jobs = (units, waits) => [...(units ?? []).map((u) => ({ kind: "unit", ...u })), ...(waits ?? [])].sort((a, b) => (b.secs ?? 0) - (a.secs ?? 0));

// CPUs in use across connected machines with a reading, and the machine with the most idle ones.
export function capacity(cards, samples) {
  let busy = 0;
  let total = 0;
  let freest = null;
  for (const m of cards) {
    const s = samples.get(m.name);
    if (m.state !== "connected" || s?.busy == null || !s.cpus) continue;
    const used = (s.busy / 100) * s.cpus;
    busy += used;
    total += s.cpus;
    if (!freest || s.cpus - used > freest.free) freest = { name: m.name, free: s.cpus - used };
  }
  return total ? { busy: Math.round(busy), total, freest } : null;
}

const BLOCKED_REMIND = 10 * 60 * 1000;

// New alerts: a machine that left "connected", an agent blocked for 10 minutes. `seen` keeps what
// was raised; a machine's entry clears when it reconnects. With `seed`, it records without raising.
export function alerts(machines, agents, seen, seed = false, now = Date.now()) {
  const due = [];
  for (const m of machines) {
    if (m.state === "connected") { for (const k of seen) if (k.startsWith(`m:${m.name}:`)) seen.delete(k); continue; }
    const k = `m:${m.name}:${m.state}`;
    if (!seen.has(k)) { seen.add(k); due.push({ machine: m }); }
  }
  for (const a of agents) {
    const k = `a:${a.address}:${a.since}`;
    if (a.status !== "blocked" || !a.since || now - a.since < BLOCKED_REMIND || seen.has(k)) continue;
    seen.add(k);
    due.push({ agent: a });
  }
  return seed ? [] : due;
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
    ...(j?.disk?.total ? { disk: { used: 100 - (j.disk.available_percent ?? (j.disk.available / j.disk.total) * 100), free: j.disk.available, total: j.disk.total } } : {}),
    ...(Array.isArray(j?.gpus) ? { gpus: j.gpus.map((g) => ({ name: g.name, busy: g.busy_percent ?? 0, used: g.memory?.used ?? null, total: g.memory?.total ?? null, ...(g.watts != null ? { watts: g.watts } : {}) })) } : {}),
    ...(j?.power?.watts != null ? { watts: j.power.watts } : {}),
    ...(j?.cpu?.watts != null ? { cpuWatts: j.cpu.watts } : {}),
    ...(j?.battery ? { battery: { left: j.battery.percent, state: j.battery.charging ? "charging" : j.battery.plugged_in ? "plugged in" : "on battery" } } : {}),
  };
}

// The utility of a ZIP code and its price for homes in dollars a kWh, from the ZIP's lines of OpenEI's
// table: zip, id, name, state, service, ownership, then the commercial, industrial and home prices. A
// utility's own full service comes before a reseller's; one that only delivers has no full price.
export function utilityOf(lines) {
  const rows = String(lines ?? "").split("\n").map((line) => [...line.matchAll(/("([^"]*)"|[^,]*)(?:,|$)/g)].map((m) => (m[2] ?? m[1]).trim()))
    .map(([, , name, , service, ownership, , , home]) => ({ name, service, reseller: /marketer/i.test(ownership ?? ""), rate: Number(home) })).filter((r) => r.service === "Bundled" && r.rate > 0);
  const best = rows.find((r) => !r.reseller) ?? rows[0];
  return best ? { name: best.name, rate: Math.round(best.rate * 10000) / 10000 } : null;
}

const SUPPLY = 1.1; // what a power supply takes besides
const REST = 0.7; // how much of an idle machine's draw isn't its processor's
const POWER_DAYS = 30, MONTH_HOURS = 730;
export const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// A machine's draw from the wall in watts: measured, else what its processor and graphics cards measure and
// most of its idle watts, else between its [idle, full] watts by how busy its CPUs are, plus its graphics
// cards. A third figure is the full watts without turbo. Null without any.
export function wattsOf({ watts, cpuWatts, gpus, busy, turbo }, range) {
  if (watts != null) return watts * SUPPLY;
  if (!Array.isArray(range) || busy == null) return null;
  const cards = (gpus ?? []).reduce((sum, g) => sum + (g.watts ?? 0), 0) * SUPPLY;
  if (cpuWatts != null) return range[0] * REST + cpuWatts * SUPPLY + cards;
  const full = turbo === false ? range[2] ?? range[1] : range[1];
  return range[0] + (full - range[0]) * Math.min(1, busy / 100) + cards;
}

// The log with these machines' [name, watts] over some seconds added: { day: { secs, wh: { name } } }.
export function addPower(log, day, secs, draws) {
  const days = { ...log };
  const today = { secs: (days[day]?.secs ?? 0) + secs, wh: { ...days[day]?.wh } };
  for (const [name, watts] of draws) if (watts != null) today.wh[name] = (today.wh[name] ?? 0) + (watts * secs) / 3600;
  days[day] = today;
  for (const old of Object.keys(days).sort().slice(0, -POWER_DAYS)) delete days[old];
  return days;
}

// A month at the average draw so far, of one machine or all; time that it was away counts as none.
export function monthlyCost(log, name, rate) {
  let secs = 0, wh = 0;
  for (const day of Object.values(log)) {
    secs += day.secs;
    wh += name == null ? Object.values(day.wh).reduce((a, b) => a + b, 0) : day.wh[name] ?? 0;
  }
  if (!secs || !wh) return null;
  const watts = (wh * 3600) / secs;
  return { watts, hours: secs / 3600, cost: (watts / 1000) * MONTH_HOURS * rate };
}
export const dollars = (cost) => (cost < 10 ? `$${cost.toFixed(2)}` : `$${Math.round(cost)}`);

const gib = (bytes) => `${(bytes / 2 ** 30).toFixed(bytes < 10 * 2 ** 30 ? 1 : 0)} GiB`;

export const diskFree = (d) => `${gib(d.free)} free`;
export const diskTip = (d) => `Home folder's disk: ${gib(d.free)} free of ${gib(d.total)}, red from 90% used`;

export const lowBattery = (b) => b?.state === "on battery" && Math.round(b.left) <= 20;

// Keeps in `low` since when each machine's battery has been low.
export function noteBattery(low, machine, battery, now) {
  if (!lowBattery(battery)) low.delete(machine);
  else if (!low.has(machine)) low.set(machine, now);
}

const AVERAGE_MIN = 2;
// Adds a reading to a machine's recent ones and gives each GPU its average over them, since a render that works in
// bursts reads 0% between them. They start over when a GPU comes or goes.
export function averageGpus(recent, at, gpus) {
  const names = gpus.map((g) => g.name).join("\n");
  const kept = [...recent.filter((r) => at - r.at < AVERAGE_MIN * 60000 && r.names === names), { at, names, busy: gpus.map((g) => g.busy) }];
  return { recent: kept, gpus: gpus.map((g, i) => ({ ...g, average: kept.reduce((sum, r) => sum + r.busy[i], 0) / kept.length })) };
}

// The busiest of a machine's GPUs, null without any.
export const gpuUse = (gpus) => (gpus?.length ? Math.max(...gpus.map((g) => g.average ?? g.busy)) : null);
export const gpuTip = (g) => [g.name, g.average == null ? `${Math.round(g.busy)}% busy` : `${Math.round(g.average)}% busy over ${AVERAGE_MIN} minutes, ${Math.round(g.busy)}% now`, g.total ? `${gib(g.used)} of ${gib(g.total)}` : "shares the machine's memory"].join(" · ");

export const SETTINGS = [
  { key: "sort", label: "Sort machines", default: "listed", choices: [["listed", "hc order"], ["cpu", "CPU"], ["load", "Load/CPU"], ["name", "Name"]] },
  { key: "dir", label: "Direction", choices: [["desc", "Descending"], ["asc", "Ascending"]] },
  { key: "cards", label: "Cards", default: "slim", choices: [["slim", "Slim"], ["full", "Full"]] },
  { key: "every", label: "Refresh CPU", default: 10, choices: [[5, "5 s"], [10, "10 s"], [30, "30 s"]] },
  { key: "idle", label: "Idle agents", default: "hide", choices: [["show", "Show"], ["hide", "Hide"]] },
  { key: "offline", label: "Offline machines", default: "show", choices: [["show", "Show"], ["hide", "Hide"]] },
  { key: "ec2", label: "Stopped EC2", default: "show", choices: [["show", "Show"], ["hide", "Hide"]] },
  { key: "cost", label: "EC2 cost", default: "hide", choices: [["show", "Show"], ["hide", "Hide"]] },
  { key: "alerts", label: "Alerts", default: "on", choices: [["on", "On"], ["off", "Off"]] },
];

// Each sort keeps its own direction.
const DIRECTIONS = { listed: "asc", cpu: "desc", load: "desc", name: "asc" };

export function settings(saved) {
  const out = {};
  for (const s of SETTINGS) {
    if (s.key === "dir") continue;
    out[s.key] = s.choices.some(([v]) => v === saved?.[s.key]) ? saved[s.key] : s.default;
  }
  out.awsOff = Array.isArray(saved?.awsOff) ? saved.awsOff.filter((n) => typeof n === "string") : [];
  out.dir = {};
  for (const [k, d] of Object.entries(DIRECTIONS)) out.dir[k] = ["asc", "desc"].includes(saved?.dir?.[k]) ? saved.dir[k] : d;
  return out;
}

export const POINTS = 60;
const POINT_MS = 60000;
const mean = (a, b, n) => (a == null ? b : b == null ? a : a + (b - a) / n);

// A machine's readings { cpu, gpu, mem } over the last hour, averaged into minutes: [{ at, n, ... }].
export function addPoint(points, now, { cpu, gpu, mem }) {
  const last = points.at(-1), at = Math.floor(now / POINT_MS) * POINT_MS;
  if (last?.at !== at) return [...points, { at, n: 1, cpu, gpu, mem }].filter((p) => at - p.at < POINT_MS * POINTS);
  const n = last.n + 1;
  return [...points.slice(0, -1), { at: last.at, n, cpu: mean(last.cpu, cpu, n), gpu: mean(last.gpu, gpu, n), mem: mean(last.mem, mem, n) }];
}

// One reading's last `count` minutes, the newest at the end; null where there is none.
export function chartBars(points, key, count) {
  const bars = Array(count).fill(null), end = points.at(-1)?.at;
  for (const p of points) {
    const back = Math.round((end - p.at) / POINT_MS);
    if (back < count && p[key] != null) bars[count - 1 - back] = p[key];
  }
  return bars;
}

// CPU use of all connected machines together each minute, each counting by its CPUs. One that hasn't been
// read in a minute yet counts as in the minute before.
export function fleetPoints(cards, history, samples) {
  const list = cards.filter((m) => m.state === "connected" && samples.get(m.name)?.cpus)
    .map((m) => ({ cpus: samples.get(m.name).cpus, at: new Map((history.get(m.name) ?? []).filter((p) => p.cpu != null).map((p) => [p.at, p.cpu])) }));
  return [...new Set(list.flatMap((m) => [...m.at.keys()]))].sort((a, b) => a - b).map((at) => {
    const read = list.map((m) => ({ cpus: m.cpus, cpu: m.at.get(at) ?? m.at.get(at - POINT_MS) })).filter((m) => m.cpu != null);
    return { at, cpu: read.reduce((sum, m) => sum + m.cpu * m.cpus, 0) / read.reduce((sum, m) => sum + m.cpus, 0) };
  });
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

// The usage probe's JSON line; null when there is none.
export function parseUsage(stdout) {
  let j;
  try { j = JSON.parse(String(stdout ?? "").trim().split("\n").pop()); } catch { return null; }
  if (!j || typeof j !== "object" || !j.days) return null;
  const num = (v) => (v === "" || v == null || Number.isNaN(Number(v)) ? null : Number(v));
  return {
    today: j.today ?? null,
    days: j.days,
    behind: j.behind ?? 0,
    limits: (j.limits ?? []).map((l) => {
      const f = l.fields ?? [];
      return { name: l.name, at: l.at, five: num(f[0]), seven: num(f[1]), extra: num(f[2]), fable: num(f[3]), sevenReset: num(f[4]), fiveReset: num(f[5]) };
    }),
  };
}

// OpenRouter's balance in dollars, from its answers about the account and the key; a key that can't
// read the account's gives its own limit. Null when neither says.
export function parseCredits(credits, key) {
  const c = credits?.data, k = key?.data;
  const [left, total] = c?.total_credits != null ? [c.total_credits - (c.total_usage ?? 0), c.total_credits] : [k?.limit_remaining ?? null, k?.limit ?? null];
  return left == null && k?.usage_monthly == null ? null : { left, total, month: k?.usage_monthly ?? null, day: k?.usage_daily ?? null };
}

export function lastDays(today, n) {
  const [y, m, d] = today.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - 1, d - (n - 1 - i))).toISOString().slice(0, 10));
}

const sum = (n) => (n ? n[0] + n[1] + n[2] + n[3] : 0);
const bySpend = (by) => Object.values(by ?? {}).reduce((t, n) => [t[0] + n[0], t[1] + n[1], t[2] + n[2], t[3] + n[3]], [0, 0, 0, 0]);

// An idle session keeps saving the limits of its last request, so the latest save can be old news.
// Within one window use only grows, and the next window resets at least 5 hours later: the highest
// reading of the latest window is the newest.
function newestWindow(a, b, pct, reset) {
  const [ra, rb] = [a[reset], b[reset]];
  if (ra == null || rb == null) return a.at >= b.at ? a : b;
  if (Math.abs(ra - rb) >= 3600) return ra > rb ? a : b;
  return (a[pct] ?? -1) >= (b[pct] ?? -1) ? a : b;
}

export function mergeLimits(a, b) {
  const five = newestWindow(a, b, "five", "fiveReset");
  const seven = newestWindow(a, b, "seven", "sevenReset");
  const fresh = a.at >= b.at ? a : b;
  return { ...fresh, at: Math.max(a.at, b.at), five: five.five, fiveReset: five.fiveReset, seven: seven.seven, sevenReset: seven.sevenReset };
}

// usage: machine -> parsed probe. Each account merges its readings from every machine.
export function usageSummary(usage, today) {
  const accounts = new Map();
  const days = new Map();
  let all = 0, out = 0, read = 0;
  for (const u of usage.values()) {
    for (const l of u.limits) accounts.set(l.name, accounts.has(l.name) ? mergeLimits(accounts.get(l.name), l) : l);
    for (const [day, by] of Object.entries(u.days)) days.set(day, (days.get(day) ?? 0) + sum(bySpend(by)));
    const t = bySpend(u.days[today]);
    all += sum(t);
    out += t[1];
    read += t[2];
  }
  const week = lastDays(today, 7).map((day) => ({ day, tokens: days.get(day) ?? 0 }));
  return {
    accounts: [...accounts.values()].sort((a, b) => a.name.localeCompare(b.name)),
    today: all, out, cached: all ? read / all : 0,
    week, weekTotal: week.reduce((s, d) => s + d.tokens, 0),
  };
}

export function tokens(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(n);
}

// Time left, to the minute under a day and to the hour beyond: 41m, 2h41m, 4d6h.
export function until(secs) {
  const m = Math.max(0, Math.floor(secs / 60));
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(m / 1440)}d${Math.floor((m % 1440) / 60)}h`;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// A local time, with the weekday when it is not today: 4:12 PM, Fri 9:00 AM.
export function clock(ms, now = Date.now()) {
  const d = new Date(ms);
  const h = d.getHours();
  const time = `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  return d.toDateString() === new Date(now).toDateString() ? time : `${DAYS[d.getDay()]} ${time}`;
}

export function weekday(day) {
  const [y, m, d] = day.split("-").map(Number);
  return `${DAYS[new Date(y, m - 1, d).getDay()]} ${m}/${d}`;
}

// One profile's EC2 instances, in the shape ec2.js queries; null when it is not that. A stopped
// one's `since` is when it stopped, which AWS gives only inside the reason text.
export function parseInstances(stdout, profile) {
  let j;
  try { j = JSON.parse(String(stdout ?? "")); } catch { return null; }
  if (!Array.isArray(j)) return null;
  return j.filter((i) => i?.id).map((i) => {
    const stopped = i.reason?.match(/\((\S+) (\S+) GMT\)/);
    const since = Date.parse(i.state !== "stopped" ? i.since : stopped ? `${stopped[1]}T${stopped[2]}Z` : "");
    return { id: i.id, name: i.name || i.id, type: i.type, state: i.state, zone: i.zone, spot: i.life === "spot", op: i.op ?? null, tenancy: i.tenancy ?? null, profile, since: since || null };
  });
}

export const regionOf = (zone) => String(zone ?? "").match(/^[a-z]+(?:-[a-z]+)+-\d+/)?.[0] ?? "";

// What tells one hourly price from another: the region, or the zone for spot, the type, the operating system and the tenancy.
export const priceKey = (i) => [i.spot ? `spot ${i.zone}` : regionOf(i.zone), i.type, i.op, i.tenancy].join(" ");

// Dollars an hour from AWS's price list, whose entries are JSON in text; null without one.
export function parsePrice(stdout) {
  try {
    const terms = JSON.parse(stdout).flatMap((text) => Object.values(JSON.parse(text).terms?.OnDemand ?? {}));
    const hour = terms.flatMap((term) => Object.values(term.priceDimensions)).find((d) => d.unit === "Hrs" && Number(d.pricePerUnit?.USD) > 0);
    return hour ? Number(hour.pricePerUnit.USD) : null;
  } catch { return null; }
}

// What a running instance has cost since its launch. AWS bills by the second, and a minute at least.
export const runningCost = (i, rate, now) => (rate && i.since && i.state === "running" ? (Math.max(60000, now - i.since) / 3600000) * rate : null);

// Every profile's instances once each, stopped ones last; two profiles can share an account.
export function instanceRows(profiles) {
  const byId = new Map(profiles.flatMap((p) => p.list).map((i) => [i.id, i]));
  return [...byId.values()].sort((a, b) => (a.state === "stopped") - (b.state === "stopped") || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

// Each month's EC2 cost in cents, oldest first, from Cost Explorer grouped by service and usage type.
export function parseCost(stdout) {
  let j;
  try { j = JSON.parse(String(stdout ?? "")); } catch { return null; }
  if (!Array.isArray(j?.ResultsByTime)) return null;
  return j.ResultsByTime.map((r) => {
    const out = { month: r.TimePeriod.Start.slice(0, 7), compute: 0, hours: 0, storage: 0, other: 0 };
    for (const { Keys: [, type], Metrics: m } of r.Groups ?? []) {
      const kind = /(Box|Spot|Dedicated|Host)Usage/.test(type) ? "compute" : /EBS:/.test(type) ? "storage" : "other";
      out[kind] += Number(m.UnblendedCost.Amount) * 100;
      if (kind === "compute") out.hours += Number(m.UsageQuantity.Amount);
    }
    return out;
  });
}

// The latest month and the one before, over the accounts behind these profiles, each counted once.
export function costTotals(saved, names) {
  const mine = new Map();
  for (const name of names) {
    const id = saved.profiles[name]?.account;
    if (id && !mine.has(id)) mine.set(id, { name, ...saved.accounts[id] });
  }
  const accounts = [...mine.values()];
  const read = accounts.filter((a) => a.months);
  const errors = accounts.filter((a) => a.error);
  if (!read.length) return { now: null, errors };
  const months = read.flatMap((r) => r.months);
  const add = (month) => {
    const out = { month, compute: 0, hours: 0, storage: 0, other: 0 };
    for (const m of months) if (m.month === month) for (const k of ["compute", "hours", "storage", "other"]) out[k] += m[k];
    return { ...out, total: out.compute + out.storage + out.other };
  };
  const [before, now] = [...new Set(months.map((m) => m.month))].sort().slice(-2);
  return { now: add(now ?? before), before: now ? add(before) : null, at: Math.min(...read.map((r) => r.read)), errors };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (month) => MONTHS[Number(month.slice(5)) - 1];

export const price = (cents) => (cents < 10000 ? `$${(cents / 100).toFixed(2)}` : `$${thousands(cents / 100)}`);
export const thousands = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ",");

// What the AWS CLI said went wrong, and the command that signs in again when that is the fix.
export function awsError(text, profile) {
  const login = String(text ?? "").match(/aws (?:sso )?login/)?.[0];
  if (login) return { error: "signed out", fix: `${login} --profile ${profile}` };
  const line = String(text ?? "").split("\n").map((s) => s.trim()).find(Boolean) ?? "aws failed";
  return { error: line.match(/An error occurred \((\w+)\)/)?.[1] ?? line.replace(/^aws: \[ERROR\]: /, ""), fix: null };
}

const REASONS = {
  review_requested: "review requested", mention: "mentioned", team_mention: "team mentioned", assign: "assigned",
  author: "your thread", comment: "commented", ci_activity: "CI", state_change: "state changed",
  subscribed: "watching", manual: "subscribed", security_alert: "security alert", approval_requested: "approval requested",
};

// A notification's page: its pull request or issue, else the repository's page for its kind.
export function notificationLink(n) {
  const repo = `https://github.com/${n.repo}`;
  const api = n.url ?? "";
  const m = api.match(/^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)\/(pulls|issues|commits)\/([^/]+)$/);
  if (m) return `https://github.com/${m[1]}/${m[2] === "pulls" ? "pull" : m[2] === "commits" ? "commit" : "issues"}/${m[3]}`;
  return { Release: `${repo}/releases`, CheckSuite: `${repo}/actions`, Discussion: `${repo}/discussions`, RepositoryVulnerabilityAlert: `${repo}/security` }[n.type] ?? repo;
}

// `gh api notifications`, the unread ones unless `keep` picks others, newest first, as [{id, type, title, repo, number, reason, at, link}],
// the number being a pull request's or issue's; null when it is not that.
export function parseNotifications(stdout, keep = (n) => n.unread !== false) {
  let j;
  try { j = JSON.parse(String(stdout ?? "")); } catch { return null; }
  if (!Array.isArray(j)) return null;
  return j.filter((n) => n?.subject && n?.repository && keep(n)).map((n) => {
    const item = { id: String(n.id), type: n.subject.type ?? "", title: n.subject.title ?? "", repo: n.repository.full_name ?? "", url: n.subject.url ?? null,
      reason: REASONS[n.reason] ?? String(n.reason ?? "").replace(/_/g, " "), at: Date.parse(n.updated_at) || 0, seen: Date.parse(n.last_read_at) || 0 };
    const number = item.url?.match(/\/(?:pulls|issues)\/(\d+)$/)?.[1] ?? null;
    return { ...item, number, link: notificationLink(item) };
  }).sort((a, b) => b.at - a.at);
}

const RULE = /^\s*[─━▔]{10,}/;
const MESSAGE = /^[⏺●•] /;
// Claude Code's own lines under a message: a tool's output, a count of what it ran, a hint at the right edge.
const ASIDE = /^\s*⎿|^\s+(Ran|Read|Searched for|Recalled|Wrote) \d+ (shell command|file|pattern|memor)|^\s{30,}\S/;

// What an agent said last, from its terminal's text, as lines with its wrapping undone; tables are
// left out. With `asking`, the question of the dialog it has open, or the usage limit it hit.
export function lastWords(text, asking = false) {
  const rows = String(text ?? "").split("\n").filter((s) => !s.startsWith("[hc] ")).map((s) => s.replace(/\s*│?\s*$/, ""));
  let from = -1, to = rows.length;
  if (asking) {
    to = rows.findLastIndex((s) => /^[\s│]*❯?\s*1\. /.test(s));
    from = to < 0 ? -1 : rows.findLastIndex((s, i) => i < to && RULE.test(s));
    const limit = rows.slice(Math.max(0, from - 6), Math.max(0, from)).join("\n").match(/You've hit your .*limit.*/);
    if (limit) return [limit[0]];
  }
  if (from < 0) {
    from = rows.findLastIndex((s) => MESSAGE.test(s) && !/^. (\w+\(|Background command)/.test(s));
    if (from < 0) return [];
    to = rows.findIndex((s, i) => i > from && (RULE.test(s) || ASIDE.test(s) || /^[✻✽✶✢⏺●•❯›]/.test(s)));
    if (to < 0) to = rows.length;
    rows[from] = rows[from].slice(2);
    from--;
  }
  const lines = [];
  let open = false;
  for (const row of rows.slice(from + 1, to)) {
    const s = row.trim();
    if (!s || /^[│┌├└╭╰]/.test(s)) { open = false; continue; }
    const item = s.match(/^[-*•] (.*)/);
    if (open && !item && !/^\d+\. /.test(s)) lines[lines.length - 1] += ` ${s}`;
    else lines.push(item ? `• ${item[1]}` : s);
    open = true;
  }
  return lines;
}

// The agents that need you or finished while you weren't looking, newest first, without the ones
// dismissed in this state (`read` has each one's id by address).
export function agentNotices(agents, read = {}) {
  return agents.filter((a) => a.status === "blocked" || a.status === "done").map((a) => ({
    id: `agent-${a.address}@${a.since ?? a.seq}`, address: a.address, type: "Agent", repo: a.space_name || "", title: a.pane_name || a.title?.replace(/^\W+/, "").trim() || a.tab_name || a.address,
    by: a.program?.name || "The agent", at: a.since ?? 0, reason: "", loud: a.status === "blocked", group: "ready", focused: Boolean(a.focused),
    status: a.status === "blocked" ? { name: "Needs you", state: "blocked" } : { name: "Ready", state: "done" },
  })).filter((n) => read[n.address] !== n.id).sort((a, b) => b.at - a.at);
}

const WORKED = 3; // an agent that names a pull request less often may only have listed it
// The agent that knows a pull request best: one that worked on it, then one in a clone of its repository, the one
// that names it most, one that is free, and the one that changed last. `near` is what finder.py found, by address.
// One that waits for your answer can't take a message.
export function bestAgent(agents, near, number) {
  const titled = new RegExp(`(^|\\D)${number}(\\D|$)`);
  const score = (a) => [titled.test(a.title ?? "") || near[a.address].named >= WORKED, near[a.address].clone, titled.test(a.title ?? ""), near[a.address].named, a.status !== "working", a.since ?? 0].map(Number);
  const fits = agents.filter((a) => a.status !== "blocked" && (near[a.address]?.clone || near[a.address]?.named)).map((a) => ({ a, by: score(a) }));
  const best = fits.sort((x, y) => { const i = x.by.findIndex((v, i) => v !== y.by[i]); return i < 0 ? 0 : y.by[i] - x.by[i]; })[0]?.a;
  if (!best) return null;
  const title = best.pane_name || best.title?.replace(/^\W+/, "").trim() || best.address;
  return { address: best.address, name: best.space_name || title, title };
}

const AUTHOR = "author{login __typename}";
const COMMENTS = `comments(last:10){nodes{${AUTHOR} createdAt bodyText url}}`;
const THREAD = `__typename ... on PullRequest{state isDraft headRefOid viewerDidAuthor viewerLatestReview{state commit{oid}} viewerLatestReviewRequest{id} mergeStateStatus baseRefName early:comments(first:5){nodes{author{login}}} ${AUTHOR} createdAt mergedAt mergedBy{login} reviewDecision additions deletions bodyText ${COMMENTS} reviews(last:10){nodes{${AUTHOR} submittedAt state bodyText url comments(first:10){nodes{bodyText url}}}} commits(last:1){nodes{commit{statusCheckRollup{state}}}}} ... on Issue{state ${AUTHOR} createdAt bodyText ${COMMENTS}}`;

// One GraphQL query for the pull requests and issues of these notifications.
export function threadsQuery(items) {
  const one = (n, i) => {
    const [owner, name] = n.repo.split("/").map((s) => JSON.stringify(s));
    return `n${i}:repository(owner:${owner},name:${name}){viewerPermission viewerDefaultMergeMethod issueOrPullRequest(number:${n.number}){${THREAD}}}`;
  };
  return `query{viewer{login} ${items.map(one).join(" ")}}`;
}

const REVIEWS = { APPROVED: "approved it", CHANGES_REQUESTED: "requested changes", COMMENTED: "reviewed it" };
const CHECKS = { SUCCESS: "passed", FAILURE: "failed", ERROR: "failed", PENDING: "running", EXPECTED: "running" };
const DECISIONS = { APPROVED: "approved", CHANGES_REQUESTED: "changes requested", REVIEW_REQUIRED: "review required" };
const BOT_LINES = 4;

// The commit you could approve: of someone else's open pull request that asks for your review or that
// you can write to, unless you approved that commit already.
const canWrite = (permission) => ["ADMIN", "MAINTAIN", "WRITE"].includes(permission);
function approvable(p, permission) {
  const asked = p.viewerLatestReviewRequest || canWrite(permission);
  const did = p.viewerLatestReview?.state === "APPROVED" && p.viewerLatestReview.commit?.oid === p.headRefOid;
  return p.state === "OPEN" && !p.isDraft && !p.viewerDidAuthor && asked && !did ? p.headRefOid ?? null : null;
}

// How to merge a pull request that you can merge and that passes everything its branch requires.
function mergeable(p, { viewerPermission, viewerDefaultMergeMethod }, ready = ["CLEAN", "HAS_HOOKS"].includes(p.mergeStateStatus)) {
  return ready && p.state === "OPEN" && !p.isDraft && canWrite(viewerPermission) ? { head: p.headRefOid, method: viewerDefaultMergeMethod.toLowerCase(), base: p.baseRefName } : null;
}

// How to merge one that your approval may be all that is missing from: GitHub doesn't say what blocks
// it, so a review it waits for with no check failing or running.
function approveThenMerge(p, repo) {
  const checks = p.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? "SUCCESS";
  const waits = p.mergeStateStatus === "BLOCKED" && p.reviewDecision === "REVIEW_REQUIRED" && checks === "SUCCESS";
  return approvable(p, repo.viewerPermission) ? mergeable(p, repo) ?? mergeable(p, repo, waits) : null;
}

// What else you can ask for on an open pull request: a review where CodeRabbit is at work, a rebase of
// Dependabot's, another run of checks that failed, and an agent to look into them.
function askable(p, permission) {
  if (p.__typename !== "PullRequest" || p.state !== "OPEN") return [];
  const write = canWrite(permission), checks = CHECKS[p.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state];
  const rabbit = [p.early, p.comments, p.reviews].some((list) => list?.nodes.some((x) => x.author?.login === "coderabbitai"));
  return [rabbit && "rabbit", write && p.author?.login === "dependabot" && "rebase", write && checks === "failed" && "rerun", checks === "failed" && "look"].filter(Boolean);
}

// The answer to threadsQuery, as each item's {status, facts, updates, detail, link, approve, merge, both, more, head, unsure}, in order; {} for
// one that could not be read, null when nothing could. The updates are what others did since you last
// read the thread, else the last thing a person did, else its description.
export function parseThreads(stdout, items) {
  let data;
  try { data = JSON.parse(String(stdout ?? "")).data; } catch { return null; }
  if (!data?.viewer) return null;
  const me = data.viewer.login;
  return items.map((n, i) => {
    const p = data[`n${i}`]?.issueOrPullRequest;
    if (!p) return {};
    const event = (who, at, kind, url, ...texts) => {
      const lines = texts.flatMap((s) => String(s ?? "").split("\n")).map((s) => s.trim()).filter(Boolean);
      const bot = who?.__typename === "Bot";
      const cut = bot && lines.length > BOT_LINES;
      return { by: who?.login ?? "someone", bot, kind, url, at: Date.parse(at) || 0, lines: cut ? [...lines.slice(0, BOT_LINES), "…"] : lines };
    };
    const all = [
      ...p.comments.nodes.map((c) => event(c.author, c.createdAt, "commented", c.url, c.bodyText)),
      ...(p.reviews?.nodes ?? []).filter((r) => REVIEWS[r.state]).map((r) => event(r.author, r.submittedAt, REVIEWS[r.state], (!r.bodyText && r.comments.nodes[0]?.url) || r.url, r.bodyText, ...r.comments.nodes.map((c) => c.bodyText))),
      ...(p.mergedAt ? [event(p.mergedBy, p.mergedAt, "merged it", null)] : []),
    ].filter((e) => e.by !== me).sort((a, b) => b.at - a.at);
    const news = all.filter((e) => e.at > n.seen);
    const said = news.find((e) => e.lines.length);
    const link = (said ?? news.find((e) => e.url))?.url; // to what the row quotes, not only its page
    const state = p.state === "OPEN" && p.isDraft ? "draft" : p.state.toLowerCase();
    const opened = event(p.author, p.createdAt, "opened it", null, p.bodyText);
    return {
      status: { name: state[0].toUpperCase() + state.slice(1), state: p.__typename === "Issue" && state === "closed" ? "merged" : state },
      facts: p.__typename === "PullRequest" ? { added: p.additions, removed: p.deletions, checks: CHECKS[p.commits.nodes[0]?.commit.statusCheckRollup?.state] ?? null, review: state === "open" ? DECISIONS[p.reviewDecision] ?? null : null } : null,
      updates: news.length ? news : [all.find((e) => !e.bot) ?? (opened.by === me ? all[0] : null) ?? opened],
      detail: said ? `${said.by}: ${said.lines[0].slice(0, 200)}` : "",
      ...(link ? { link } : {}),
      approve: approvable(p, data[`n${i}`].viewerPermission),
      merge: mergeable(p, data[`n${i}`]),
      both: approveThenMerge(p, data[`n${i}`]),
      more: askable(p, data[`n${i}`].viewerPermission),
      head: p.headRefOid ?? null,
      unsure: p.state === "OPEN" && p.mergeStateStatus === "UNKNOWN", // GitHub is still working it out
    };
  });
}

// Why `jira-arriba auth status --json` failed, which it does alike without a login and without a
// network. One that passes by itself is `brief`.
export function jiraLoginError(stdout, stderr) {
  let why = String(stderr ?? "").trim();
  try { why = JSON.parse(String(stdout ?? "")).error || why; } catch {}
  if (/^Not logged in|Jira API 401/.test(why)) return { text: "signed out; run jira-arriba auth login", why, brief: false };
  if (/could not refresh its token/.test(why)) return { text: "can't renew the Jira login", why: `${why} It may also be the network.`, brief: true };
  return { text: "can't reach Jira", why: why || "jira-arriba failed", brief: true };
}

export const JIRA_ROLES = ["assigned", "reported", "watching"];
export const JIRA_SPANS = [1, 3, 7];
export const jiraView = (saved) => ({ off: (saved?.off ?? []).filter((r) => JIRA_ROLES.includes(r)), days: JIRA_SPANS.includes(saved?.days) ? saved.days : 3 });
const stamp = (s) => Date.parse(String(s ?? "").replace(/([+-]\d\d)(\d\d)$/, "$1:$2")) || 0;
const names = (node, id) => (node?.type === "mention" && node.attrs?.id === id) || (node?.content ?? []).some((n) => names(n, id));
const inline = (node) => (node?.type === "text" ? node.text : node?.type === "hardBreak" ? "\n" : node?.type === "mention" || node?.type === "emoji" ? node.attrs?.text ?? ""
  : node?.type === "inlineCard" ? node.attrs?.url ?? "" : (node?.content ?? []).map(inline).join(""));

// A Jira comment's lines of text: list items get a bullet, and a table row is one line.
export function commentLines(node) {
  const kids = node?.content ?? [];
  if (["paragraph", "heading", "codeBlock"].includes(node?.type)) return inline(node).split("\n").map((s) => s.trim()).filter(Boolean);
  if (node?.type === "tableRow") return [kids.map((c) => commentLines(c).join(" ")).join(" · ")];
  if (node?.type === "listItem") return kids.flatMap(commentLines).map((line, i) => (i || line.startsWith("• ") ? line : `• ${line}`));
  return kids.flatMap(commentLines);
}

// A Jira search with changelogs, as one item per issue that other people changed in the last days:
// a comment, a new status, or giving it to you. Your own later work on an issue counts as reading it.
export function parseJira(stdout, { me, site, now, days = 3, read = {} }) {
  let j;
  try { j = JSON.parse(String(stdout ?? "")); } catch { return null; }
  if (!Array.isArray(j?.issues)) return null;
  return j.issues.flatMap(({ key, fields: f, changelog }) => {
    const done = f.status?.statusCategory?.key === "done";
    const mine = f.assignee?.accountId === me && !done;
    const history = changelog?.histories ?? [];
    const all = [
      ...history.map((h) => ({ at: stamp(h.created), by: h.author, items: h.items ?? [] })),
      ...(f.comment?.comments ?? []).map((c) => ({ at: stamp(c.created), by: c.author, body: c.body, items: [] })),
      { at: stamp(f.created), by: f.creator, items: mine && !history.some((h) => h.items?.some((i) => i.field === "assignee")) ? [{ field: "assignee", to: me }] : [] },
    ];
    const seen = Math.max(now - days * 86400000, read[key] ?? 0, ...all.filter((a) => a.by?.accountId === me).map((a) => a.at));
    const news = all.filter((a) => a.at > seen && a.by?.accountType !== "app").sort((a, b) => b.at - a.at).flatMap((a) => [
      ...(a.body ? [{ ...a, kind: names(a.body, me) ? "mentioned you" : "commented" }] : []),
      ...a.items.flatMap((i) => (i.field === "status" ? [{ ...a, kind: `moved to ${i.toString}` }] : i.field === "assignee" && i.to === me && mine ? [{ ...a, kind: "assigned to you" }] : [])),
    ]);
    if (!news.length) return [];
    const loud = news.find((a) => a.kind === "mentioned you") ?? news.find((a) => a.kind === "assigned to you");
    const said = loud?.body ? loud : news.find((a) => a.body);
    const by = (said ?? loud ?? news[0]).by?.displayName ?? "someone";
    const updates = news.map((a) => ({ by: a.by?.displayName ?? "someone", kind: a.kind, at: a.at, lines: a.kind.startsWith("moved") ? [] : commentLines(a.body) }));
    const line = commentLines(said?.body)[0];
    const moved = news.find((a) => a.kind.startsWith("moved"));
    return [{ id: `jira-${key}`, type: "Jira", repo: key, title: f.summary ?? "", detail: line ? `${by.split(" ")[0]}: ${line.slice(0, 200)}` : by, updates, loud: Boolean(loud),
      status: { name: f.status?.name ?? "", done }, reason: (loud ?? moved ?? news[0]).kind, at: news[0].at, link: `https://${site}/browse/${key}`,
      group: loud ? "needs" : !moved ? "comments" : done ? "finished" : "moved",
      role: f.assignee?.accountId === me ? "assigned" : f.reporter?.accountId === me ? "reported" : "watching" }];
  }).sort((a, b) => b.at - a.at);
}

// An issue's updates, newest first, with one person's within ten minutes of each other as one entry:
// what they did in order, and the lines of each comment.
export function visits(updates) {
  const list = [];
  for (const u of updates) {
    let v = list.at(-1);
    if (v?.by !== u.by || v.from - u.at > 10 * 60000) list.push(v = { by: u.by, at: u.at, kinds: [], comments: [] });
    v.from = u.at;
    v.kinds = [u.kind, ...v.kinds.filter((k) => k !== u.kind)];
    if (u.lines.length) v.comments.unshift(u.lines);
  }
  return list.map(({ by, at, kinds, comments }) => ({ by, at, kinds, comments }));
}

export const initials = (name) => name.split(/[\s_-]+/).filter(Boolean).map((w) => [...w][0]).filter((_c, i, a) => i === 0 || i === a.length - 1).join("").toUpperCase();

// The Mattermost channels with messages you haven't seen, newest first. Muted ones stay out.
export function unreadChannels(channels, members) {
  const mine = new Map(members.map((m) => [m.channel_id, m]));
  return channels.flatMap((c) => {
    const m = mine.get(c.id);
    const count = m ? c.total_msg_count - m.msg_count : 0;
    if (!m || c.delete_at || m.notify_props?.mark_unread === "mention" || (count <= 0 && !m.mention_count)) return [];
    return [{ id: c.id, type: c.type, name: c.name, label: c.display_name, team: c.team_id, at: c.last_post_at, seen: m.last_viewed_at, count, mentions: m.mention_count, key: `${c.last_post_at} ${m.last_viewed_at} ${count}` }];
  }).sort((a, b) => b.at - a.at);
}

const otherUser = (channel, me) => channel.name.split("__").find((id) => id !== me.id) ?? me.id;

// The users whose names a channel's notice shows.
export const needsName = (channel, posts, me) => [...new Set([...posts.map((p) => p.user_id), ...(channel.type === "D" ? [otherUser(channel, me)] : [])])];

function postLines(p) {
  const texts = [p.message, ...(p.props?.attachments ?? []).flatMap((a) => (p.message ? [] : [a.pretext, a.title, a.text || a.fallback]))];
  const lines = texts.filter(Boolean).join("\n").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").split("\n").map((s) => s.trim()).filter(Boolean);
  const files = p.file_ids?.length ?? 0;
  return files ? [...lines, files === 1 ? "sent a file" : `sent ${files} files`] : lines;
}

// One row for a channel's unread messages: the newest, or the newest that mentions you.
export function channelNotice(channel, posts, { url, me, teams, names }) {
  const notify = me.notify_props ?? {};
  const keys = [`@${me.username}`, ...(notify.mention_keys ?? "").split(","), ...(notify.first_name === "true" ? [me.first_name] : []), ...(notify.channel === "true" ? ["@channel", "@all", "@here"] : [])]
    .map((k) => (k ?? "").trim().toLowerCase()).filter(Boolean);
  const names_me = (p) => { const text = ` ${p.message.toLowerCase()} `; return keys.some((k) => { const i = text.indexOf(k); return i >= 0 && !/[\w@]/.test(text[i - 1]) && !/\w/.test(text[i + k.length]); }); };
  const said = posts.filter((p) => !p.type?.startsWith("system_")).sort((a, b) => b.create_at - a.create_at);
  if (!said.length) return null;
  const direct = channel.type === "D" || channel.type === "G";
  const mentioned = !direct && channel.mentions > 0;
  const top = (mentioned && said.find(names_me)) || said[0];
  const who = (p) => p.props?.override_username || names.get(p.user_id) || "someone";
  const text = postLines(top)[0] ?? "sent a message";
  const team = teams.find((x) => x.id === channel.team) ?? teams[0];
  return {
    id: `mattermost-${channel.id}`, channel: channel.id, type: "Mattermost", at: channel.at,
    repo: channel.type === "D" ? `@${names.get(otherUser(channel, me)) ?? channel.label}` : channel.type === "G" ? channel.label : `~${channel.label}`,
    title: channel.type === "D" ? text : `${who(top)}: ${text}`, detail: "", loud: direct || mentioned, group: "unread",
    reason: direct ? "direct message" : mentioned ? "mentioned" : `${said.length} new`,
    status: direct || mentioned ? { name: direct ? "Direct message" : "Mentioned you", state: "blocked" } : { name: "Unread", state: "accent" },
    updates: said.slice(0, 20).map((p) => ({ by: who(p), kind: "wrote", at: p.create_at, lines: postLines(p) })),
    link: `${url}/${team?.name ?? "_redirect"}/pl/${top.id}`,
  };
}

// What the filters leave in. What needs you always shows.
export const jiraShown = (list, view, now) => list.filter((n) => now - n.at < view.days * 86400000 && (n.loud || !view.off.includes(n.role)));

const LOUD = new Set(["review requested", "mentioned", "team mentioned", "assigned", "approval requested", "security alert"]);
const NOTICES = [
  { id: "needs", label: "Needs you", brief: ["needs you", "need you"], has: (n) => n.loud || LOUD.has(n.reason) },
  { id: "ready", label: "Ready", brief: ["ready", "ready"], has: (n) => n.group === "ready" },
  { id: "unread", label: "Unread", brief: ["unread", "unread"], has: (n) => n.group === "unread" },
  { id: "comments", label: "Comments", brief: ["comment", "comments"], has: (n) => n.group === "comments" },
  { id: "moved", label: "Moved", brief: ["moved", "moved"], has: (n) => n.group === "moved" },
  { id: "finished", label: "Finished", brief: ["finished", "finished"], has: (n) => n.group === "finished" },
  { id: "releases", label: "Releases", brief: ["release", "releases"], has: (n) => n.type === "Release" },
  { id: "yours", label: "Yours", brief: ["yours", "yours"], has: (n) => n.reason === "your thread" || n.reason === "CI" },
  { id: "following", label: "Following", brief: ["following", "following"], has: () => true },
];

const SEEN_KEPT = 300;
export const noticeKey = (n) => `${n.id}@${n.at}`;

// What GitHub's list shows, in groups of which one is always on: turning off the last of a group turns on its others.
const VIEW = [{ unread: true, read: false }, { open: true, merged: true, closed: true }];
export const readView = (saved) => Object.fromEntries(VIEW.flatMap(Object.entries).map(([key, on]) => [key, saved?.[key] ?? on]));
export function toggleView(view, key) {
  const group = Object.keys(VIEW.find((g) => key in g)), next = { ...view, [key]: !view[key] };
  return group.some((k) => next[k]) ? next : { ...next, ...Object.fromEntries(group.map((k) => [k, k !== key])) };
}

// Whether a pull request or issue is open, merged or closed; null for what has no such state or isn't read yet.
export function stateOf({ type, status }) {
  const state = status?.state;
  return state === "draft" ? "open" : state === "merged" && type === "Issue" ? "closed" : ["open", "merged", "closed"].includes(state) ? state : null;
}

// The notifications not among the `seen` keys; none before there is any record.
export const unseen = (list, seen) => (seen ? list.filter((n) => !seen.includes(noticeKey(n))) : []);

// `seen` with these notifications added, or the same one when it has them all.
export function see(list, seen) {
  const add = list.map(noticeKey).filter((k) => !seen?.includes(k));
  return seen && !add.length ? seen : [...add, ...(seen ?? [])].slice(0, SEEN_KEPT);
}

// Notifications in the groups that have any: what needs you, agents that finished, Jira's by what happened, yours, what you follow, then releases.
export function groupNotifications(list) {
  const groups = NOTICES.map((g) => ({ ...g, items: [] }));
  for (const n of list) groups.find((g) => g.has(n)).items.push(n);
  return ["needs", "ready", "unread", "comments", "moved", "finished", "yours", "following", "releases"].map((id) => groups.find((g) => g.id === id)).filter((g) => g.items.length)
    .map(({ id, label, brief, items }) => ({ id, label, items, brief: `${items.length} ${brief[items.length === 1 ? 0 : 1]}` }));
}
