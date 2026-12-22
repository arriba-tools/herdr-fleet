import { exec } from "herdr";
import { cpuSample, splitPrint } from "./model.js";

// Some machines keep wait-arriba in a folder that a non-login PATH lacks. Windows has no load average.
const PRINT = 'PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"; wait-arriba print --json || exit; ' +
  'printf "\\nLOAD %s\\n" "$(cat /proc/loadavg 2>/dev/null || sysctl -n vm.loadavg 2>/dev/null)"';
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
  const tries = way.get(machine) === "direct" ? ["direct"] : ["sh", "direct"];
  let why = "wait-arriba not found";
  for (const w of tries) {
    try {
      const r = w === "direct" ? await exec("wait-arriba", ["print", "--json"], opts) : await exec("sh", ["-c", PRINT], opts);
      if (r.code === 0) {
        way.set(machine, w);
        return w === "direct" ? { json: JSON.parse(r.stdout), load: null } : splitPrint(r.stdout);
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
    const { json, load } = await print(machine);
    const s = cpuSample(json, Date.now(), load);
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
