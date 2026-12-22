import { exec } from "herdr";
import { cpuSample } from "./model.js";

// Some machines keep wait-arriba in a folder that a non-login PATH lacks.
const FALLBACK = 'PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"; exec wait-arriba print --json';
export const HISTORY_KEEP = 24;

const way = new Map();
const started = new Map();
const running = new Set(); // a closed view's task may never reach finally, so started times it out
const STUCK_AFTER = 45000;
export const SAMPLES = { count: 0 };
export const LAST = new Map();
export const HISTORY = new Map();

async function print(machine) {
  const opts = { on: machine, timeout: 20000 };
  const tries = way.get(machine) === "sh" ? ["sh"] : ["direct", "sh"];
  let why = "wait-arriba not found";
  for (const w of tries) {
    try {
      const r = w === "direct" ? await exec("wait-arriba", ["print", "--json"], opts) : await exec("sh", ["-c", FALLBACK], opts);
      if (r.code === 0) {
        way.set(machine, w);
        return JSON.parse(r.stdout);
      }
      why = r.stderr.trim().split("\n").pop() || why;
    } catch (e) {
      why = String(e?.message ?? e);
    }
  }
  throw new Error(why);
}

// Resolves false when the machine's last sample is still running or started under fresh ms ago.
export async function sample(machine, fresh = 0) {
  const now = Date.now();
  if (now - (started.get(machine) ?? 0) < (running.has(machine) ? STUCK_AFTER : fresh)) return false;
  started.set(machine, now);
  running.add(machine);
  try {
    const s = cpuSample(await print(machine));
    LAST.set(machine, s);
    const h = HISTORY.get(machine) ?? [];
    h.push(s.busy);
    if (h.length > HISTORY_KEEP) h.splice(0, h.length - HISTORY_KEEP);
    HISTORY.set(machine, h);
  } catch (e) {
    LAST.set(machine, { ...(LAST.get(machine) ?? {}), error: String(e?.message ?? e) });
  } finally {
    if (started.get(machine) === now) running.delete(machine);
    SAMPLES.count++;
  }
  return true;
}
