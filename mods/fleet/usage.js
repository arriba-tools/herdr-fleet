import { exec } from "herdr";
import { base64 } from "./base64.js";
import { parseUsage } from "./model.js";

// Runs on each machine under python3 (or python). It adds up the tokens in Claude Code's
// transcripts for the last 8 days, reading only what each file gained since its last run (its place
// is kept in ~/.cache/herdr-fleet/usage-v1.json) and stopping after the seconds given, and reports
// each account's limits as the status line last saved them in /tmp/statusline-limits-<account>, and
// Codex's from its newest session.
export const USAGE_PY = String.raw`import glob, json, os, sys, tempfile, time
from datetime import datetime, timedelta

BUDGET = float(sys.argv[1]) if len(sys.argv) > 1 else 40
KEEP_DAYS = 8
start = time.time()
home = os.path.expanduser("~")
state_path = os.path.join(home, ".cache", "herdr-fleet", "usage-v1.json")
try:
    with open(state_path) as fh:
        state = json.load(fh)
except (OSError, ValueError):
    state = {}
files = state.setdefault("files", {})
first_day = (datetime.now() - timedelta(days=KEEP_DAYS - 1)).strftime("%Y-%m-%d")
cutoff = time.time() - KEEP_DAYS * 86400


def day_of(stamp):
    try:
        return datetime.fromisoformat(stamp.replace("Z", "+00:00")).astimezone().strftime("%Y-%m-%d")
    except ValueError:
        return None


def scan(path, size, f):
    with open(path, "rb") as fh:
        fh.seek(f["offset"])
        data = fh.read(64 << 20)
    end = data.rfind(b"\n") + 1
    f["offset"] += end
    last = f["last"]
    for line in data[:end].split(b"\n"):
        if b'"output_tokens"' not in line or b'"assistant"' not in line:
            continue
        try:
            e = json.loads(line)
        except ValueError:
            continue
        m = e.get("message") or {}
        u = m.get("usage")
        if e.get("type") != "assistant" or not isinstance(u, dict):
            continue
        key = "%s:%s" % (m.get("id"), e.get("requestId"))
        if key in last:
            continue
        last.append(key)
        del last[:-64]
        day = day_of(e.get("timestamp") or "")
        if not day or day < first_day:
            continue
        n = f["days"].setdefault(day, {}).setdefault(m.get("model") or "?", [0, 0, 0, 0])
        n[0] += u.get("input_tokens") or 0
        n[1] += u.get("output_tokens") or 0
        n[2] += u.get("cache_read_input_tokens") or 0
        n[3] += u.get("cache_creation_input_tokens") or 0
    return f["offset"] < size


found = []
for path in glob.iglob(os.path.join(home, ".claude", "projects", "**", "*.jsonl"), recursive=True):
    try:
        st = os.stat(path)
    except OSError:
        continue
    if st.st_mtime >= cutoff:
        found.append((st.st_mtime, st.st_size, path))
found.sort(reverse=True)
behind = 0
for _, size, path in found:
    f = files.get(path)
    if f is None or size < f["offset"]:
        f = files[path] = {"offset": 0, "days": {}, "last": []}
    while f["offset"] < size:
        if time.time() - start > BUDGET:
            behind += size - f["offset"]
            break
        if not scan(path, size, f):
            break
live = {p for _, _, p in found}
for p in list(files):
    if p not in live:
        del files[p]
for f in files.values():
    for d in [d for d in f["days"] if d < first_day]:
        del f["days"][d]
os.makedirs(os.path.dirname(state_path), exist_ok=True)
with open(state_path + ".next", "w") as fh:
    json.dump(state, fh)
os.replace(state_path + ".next", state_path)

days = {}
for f in files.values():
    for day, by in f["days"].items():
        for model, n in by.items():
            t = days.setdefault(day, {}).setdefault(model, [0, 0, 0, 0])
            for i in range(4):
                t[i] += n[i]
limits = []
for path in set(glob.glob("/tmp/statusline-limits-*") + glob.glob(os.path.join(tempfile.gettempdir(), "statusline-limits-*"))):
    try:
        text = open(path).read().strip()
        at = os.stat(path).st_mtime
    except OSError:
        continue
    if text:
        limits.append({"name": path.rsplit("statusline-limits-", 1)[1], "at": int(at * 1000), "fields": text.split("|")})

def codex():
    root = os.path.join(os.environ.get("CODEX_HOME") or os.path.expanduser("~/.codex"), "sessions")
    recent = []
    for back in range(9):
        day = datetime.fromtimestamp(time.time() - back * 86400)
        for path in glob.glob(os.path.join(root, day.strftime("%Y"), day.strftime("%m"), day.strftime("%d"), "*.jsonl")):
            try:
                recent.append((os.stat(path).st_mtime, path))
            except OSError:
                pass
    for at, path in sorted(recent, reverse=True)[:10]:
        with open(path, "rb") as fh:
            fh.seek(max(0, os.fstat(fh.fileno()).st_size - 1000000))
            lines = [line for line in fh.read().split(b"\n") if b'"rate_limits":{' in line]
        for line in reversed(lines):
            try:
                found = json.loads(line)["payload"]["rate_limits"]
            except (ValueError, KeyError, TypeError):
                continue
            if found.get("limit_id") not in (None, "codex"):
                continue
            fields = [""] * 6
            for window in (found.get("primary"), found.get("secondary")):
                if window and window.get("window_minutes"):
                    pct, reset = (1, 4) if window["window_minutes"] > 1440 else (0, 5)
                    fields[pct], fields[reset] = window.get("used_percent", ""), window.get("resets_at") or ""
            if any(field != "" for field in fields):
                return {"name": "codex", "at": int(at * 1000), "fields": fields}

try:
    found = codex()
    if found:
        limits.append(found)
except Exception:
    pass
print(json.dumps({"days": days, "limits": limits, "behind": behind, "today": datetime.now().strftime("%Y-%m-%d")}))`;

// One line with no quotes to escape, so Windows passes it whole.
const CODE = `import base64;exec(base64.b64decode('${base64(USAGE_PY)}'))`;
export const USAGE_EVERY = 300000;
export const USAGE = new Map();
const started = new Map();

export async function readUsage(machine) {
  const now = Date.now();
  if (now - (started.get(machine) ?? 0) < USAGE_EVERY - 10000) return false;
  started.set(machine, now);
  const opts = { timeout: 90000, ...(machine ? { on: machine } : {}) };
  for (const python of ["python3", "python"]) {
    try {
      const r = await exec(python, ["-c", CODE, "40"], opts);
      const u = r.code === 0 ? parseUsage(r.stdout) : null;
      if (u) { USAGE.set(machine, { ...u, at: Date.now() }); return true; }
    } catch {}
  }
  return false;
}
