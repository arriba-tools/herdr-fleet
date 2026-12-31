import { appHome, exec, readTextFile, setShared, shared } from "herdr";
import { base64 } from "./base64.js";
import { LAST } from "./cpu.js";
import { addPower, dayOf, monthlyCost, wattsOf } from "./model.js";

// The whole Mac's draw in watts, as its power controller (SMC) measures it.
const SMC_PY = String.raw`import ctypes, struct
io = ctypes.CDLL("/System/Library/Frameworks/IOKit.framework/IOKit")
io.IOServiceMatching.restype = ctypes.c_void_p
io.IOServiceGetMatchingService.argtypes = [ctypes.c_uint, ctypes.c_void_p]
io.IOServiceOpen.argtypes = [ctypes.c_uint, ctypes.c_uint, ctypes.c_uint, ctypes.POINTER(ctypes.c_uint)]
io.IOConnectCallStructMethod.argtypes = [ctypes.c_uint, ctypes.c_uint, ctypes.c_char_p, ctypes.c_size_t, ctypes.c_char_p, ctypes.POINTER(ctypes.c_size_t)]
task = ctypes.c_uint.in_dll(ctypes.CDLL("/usr/lib/libSystem.B.dylib"), "mach_task_self_").value
smc = ctypes.c_uint()
if io.IOServiceOpen(io.IOServiceGetMatchingService(0, io.IOServiceMatching(b"AppleSMC")), task, 0, ctypes.byref(smc)):
    raise SystemExit
def call(command, size=0):
    ask = bytearray(80)
    struct.pack_into("<I", ask, 0, struct.unpack(">I", b"PSTR")[0])
    struct.pack_into("<I", ask, 28, size)
    ask[42] = command
    out, length = ctypes.create_string_buffer(80), ctypes.c_size_t(80)
    return b"" if io.IOConnectCallStructMethod(smc, 2, bytes(ask), 80, out, ctypes.byref(length)) else out.raw
info = call(9)
if info and struct.pack(">I", struct.unpack_from("<I", info, 32)[0]) == b"flt ":
    print("ALL %.1f" % struct.unpack_from("<f", call(5, 4), 48)[0])`;
const PROBE = `case "$(uname)" in
  Darwin) python3 -c "import base64;exec(base64.b64decode('$1'))" ;;
  *) command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi --query-gpu=power.draw --format=csv,noheader,nounits | sed 's/^/GPU /' ;;
esac`;

const EVERY = 60000, SAVE_EVERY = 5 * 60000, NOTHING_FOR = 3600000;
export const POWER = { rate: null, plan: "", machines: {}, log: null };
const read = new Map(); // machine → { at, all, gpu }
let configAt = 0, ticked = 0, saved = 0;

async function readMachine(name) {
  const had = read.get(name);
  if (had && Date.now() - had.at < (had.all == null && had.gpu == null ? NOTHING_FOR : EVERY - 5000)) return;
  read.set(name, { ...had, at: Date.now() });
  const r = await exec("sh", ["-c", PROBE, "power", base64(SMC_PY)], { timeout: 20000, on: name }).catch(() => null);
  const sum = (tag) => { const found = [...String(r?.stdout ?? "").matchAll(new RegExp(`^${tag} +([\\d.]+)`, "gm"))]; return found.length ? found.reduce((s, m) => s + Number(m[1]), 0) : null; };
  read.set(name, { at: Date.now(), all: sum("ALL"), gpu: sum("GPU") });
}

export const watts = (name) => wattsOf({ ...read.get(name), busy: LAST.get(name)?.busy }, POWER.machines[name ?? "here"]);

// Adds up what each connected machine drew since the last minute. It counts only time that Fleet watched.
export async function tickPower(machines) {
  const now = Date.now();
  if (now - ticked < EVERY - 5000) return false;
  const secs = ticked ? Math.min(now - ticked, 2 * EVERY) / 1000 : 0;
  ticked = now;
  if (now - configAt > SAVE_EVERY) {
    configAt = now;
    try { const c = JSON.parse((await readTextFile(`${appHome()}/fleet-power.json`)) ?? "{}"); Object.assign(POWER, { rate: Number(c.rate) || null, plan: c.plan ?? "", machines: c.machines ?? {} }); } catch { POWER.rate = null; }
  }
  if (!POWER.rate) return false;
  const up = machines.filter((m) => m.state === "connected").map((m) => m.name);
  await Promise.all(up.map(readMachine));
  POWER.log = addPower(POWER.log ?? shared("fleet.power"), dayOf(now), secs, up.map((name) => [name ?? "here", watts(name)]));
  if (now - saved > SAVE_EVERY) { saved = now; setShared("fleet.power", POWER.log); }
  return true;
}

// What a machine costs a month, or all of them without a name: { cost, watts, hours, measured }.
export const powerCost = (name) => (POWER.rate && POWER.log ? monthlyCost(POWER.log, name === undefined ? null : name ?? "here", POWER.rate) : null);
export const measured = (name) => read.get(name)?.all != null;
