import { agents, appHome, exec, readTextFile, terminals } from "herdr";
import { base64 } from "./base64.js";
import { later } from "./later.js";
import { bestAgent, machineOf } from "./model.js";

const FRESH_MS = 10000, MOST_MS = 20000, REMOTE_MS = 6000;
// Whom to ask about each pull request: {at, agent}. The agent is {address, name, title}, or {folder, name} to start
// one there, undefined while it looks and null when there is neither.
const FOUND = new Map();
const key = (n) => `${n.repo}#${n.number}`;
export const agentFor = (n) => FOUND.get(key(n))?.agent;

async function askMachine(machine, code, asked) {
  for (const python of ["python3", "python"]) {
    try {
      const r = await exec(python, ["-c", code, JSON.stringify(asked)], { timeout: machine ? REMOTE_MS : MOST_MS, ...(machine ? { on: machine } : {}) });
      if (r.code === 0) return JSON.parse(r.stdout.trim().split("\n").pop());
    } catch {}
  }
  return null;
}

// Looks on every machine for the agent that knows a pull request best, or else for a clone here, then calls `done`.
export function findAgent(n, done) {
  const had = FOUND.get(key(n));
  if (had && Date.now() - had.at < (had.agent === undefined ? MOST_MS : FRESH_MS)) return;
  const entry = { at: Date.now(), agent: undefined };
  FOUND.set(key(n), entry);
  later(async () => {
    const all = agents(), running = new Map(terminals().map((k) => [k.address, k]));
    const machines = new Map([[null, []]]);
    const folders = [...running.values()].filter((k) => !machineOf(k.address)).map((k) => k.foreground?.cwd ?? k.cwd).filter(Boolean);
    for (const a of all) {
      const k = running.get(a.address), machine = machineOf(a.address);
      if (!machines.has(machine)) machines.set(machine, []);
      machines.get(machine).push({ address: a.address, pid: k?.foreground?.pid ?? k?.pid ?? 0, cwd: k?.foreground?.cwd ?? k?.cwd ?? "", title: a.title ?? "" });
    }
    const code = `import base64;exec(base64.b64decode('${base64(await readTextFile(`${appHome()}/mods/fleet/finder.py`))}'))`;
    const near = await Promise.all([...machines].map(([machine, list]) => askMachine(machine, code, { repo: n.repo, number: n.number, agents: list, folders: machine ? [] : folders })));
    const folder = near.find((r) => r?.folder)?.folder;
    entry.agent = bestAgent(all, Object.assign({}, ...near.map((r) => r?.agents)), n.number) ?? (folder ? { folder, name: folder.split("/").pop() } : null);
    done();
  });
}
