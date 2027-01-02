import { exec } from "herdr";
import { addPoint, averageGpus, cpuSample, noteBattery, parseProbe } from "./model.js";

// One call per machine and refresh. The PATH covers machines that keep wait-arriba where a non-login
// shell doesn't look. Windows stops after TURBO: hc's sh there has no awk, and it takes /qh for a path.
const PROBE = String.raw`PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"
wait-arriba print --json || exit
printf '\nLOAD %s\n' "$(cat /proc/loadavg 2>/dev/null || sysctl -n vm.loadavg 2>/dev/null)"
cpu=/sys/devices/system/cpu
if [ -r $cpu/intel_pstate/no_turbo ]; then [ "$(cat $cpu/intel_pstate/no_turbo)" = 0 ] && echo "TURBO 1" || echo "TURBO 0"
elif [ "$(cat $cpu/cpufreq/boost 2>/dev/null)" = 1 ]; then echo "TURBO 1"
elif command -v powercfg >/dev/null 2>&1; then powercfg -qh SCHEME_CURRENT SUB_PROCESSOR PERFBOOSTMODE 2>/dev/null
fi
command -v awk >/dev/null 2>&1 || exit 0
ps -Ao pcpu=,comm= 2>/dev/null | awk '{c=$1; $1=""; sub(/^ +/,""); n=split($0,p,"/"); k=p[n]; if (k ~ /^(ps|awk|sort|head|sh|cut|wait-arriba)$/) next; s[k]+=c; m[k]++} END {for (k in s) if (s[k]>=5) printf "TOP %.0f %d %s\n", s[k], m[k], k}' | sort -k2 -rn | head -3
ps -Ao pid=,ppid=,etime=,args= 2>/dev/null | awk '{ up[$1] = $2 } $4 ~ /(^|\/)wait-arriba$/ && $5 != "print" { id[++n] = $1; $1 = $2 = ""; line[n] = $0 }
  END { for (i = 1; i <= n; i++) { s = "-"; p = up[id[i]]; for (k = 0; k < 9 && p > 1; k++) { s = s "," p; p = up[p] } print "WAIT " s line[i] } }'
if [ -r /proc/uptime ] && command -v systemctl >/dev/null 2>&1; then
  units=$(systemctl --user list-units --type=service --state=running --no-legend --plain 2>/dev/null | awk '{print $1}')
  [ -n "$units" ] && systemctl --user show -p Id -p Transient -p ActiveEnterTimestampMonotonic -p Description $units 2>/dev/null |
    awk -v up="$(cut -d' ' -f1 /proc/uptime)" '
      function out() { if (tr == "yes" && d ~ /^\[systemd-run\] / && id !~ /^hc-(hold|serve)-/) printf "UNIT %d %s %s\n", up - t / 1e6, id, substr(d, 15); id = tr = t = d = "" }
      /^Id=/ { id = substr($0, 4) } /^Transient=/ { tr = substr($0, 11) } /^Description=/ { d = substr($0, 13) }
      /^ActiveEnterTimestampMonotonic=/ { t = substr($0, 31) } /^$/ { out() } END { out() }'
fi`;

const way = new Map();
const started = new Map();
const running = new Set(); // a closed view's task may never reach finally, so started times it out
const STUCK_AFTER = 45000;
export const SAMPLES = { count: 0 };
export const LAST = new Map();
// Kept for this run of Herdr, so that it outlives a reload of the mod.
const SAVED = "fleet.history";
export const HISTORY = new Map(JSON.parse(sessionStorage.getItem(SAVED) ?? "[]"));
export const LOW = new Map();
const RECENT = new Map(); // each machine's last readings of its GPUs

async function print(machine) {
  const opts = { on: machine, timeout: 20000 };
  const tries = way.get(machine) === "direct" ? ["direct"] : ["sh", "direct"];
  let why = "wait-arriba not found";
  for (const w of tries) {
    try {
      const r = w === "direct" ? await exec("wait-arriba", ["print", "--json"], opts) : await exec("sh", ["-c", PROBE], opts);
      if (r.code === 0) {
        way.set(machine, w);
        return parseProbe(r.stdout);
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
    const { json, load, top, waits, units, turbo, boost } = await print(machine);
    const s = { ...cpuSample(json, Date.now(), load), top, waits, units, turbo, boost };
    if (s.gpus) {
      const { recent, gpus } = averageGpus(RECENT.get(machine) ?? [], s.at, s.gpus);
      RECENT.set(machine, recent);
      s.gpus = gpus;
    }
    LAST.set(machine, s);
    noteBattery(LOW, machine, s.battery, now);
    HISTORY.set(machine, addPoint(HISTORY.get(machine) ?? [], s.at, { cpu: s.busy, gpu: s.gpus?.length ? Math.max(...s.gpus.map((g) => g.busy)) : null, mem: s.mem }));
    sessionStorage.setItem(SAVED, JSON.stringify([...HISTORY]));
  } catch (e) {
    LAST.set(machine, { ...(LAST.get(machine) ?? {}), error: String(e?.message ?? e) });
  } finally {
    if (started.get(machine) === now) running.delete(machine);
    SAMPLES.count++;
  }
  return true;
}
