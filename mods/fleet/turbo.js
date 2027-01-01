import { exec, setShared, shared } from "herdr";
import { LAST } from "./cpu.js";
import { readBoost } from "./model.js";

// Sets the boost mode of Windows' power plan, plugged in and on battery, and prints what it is then.
// It is one command, so that it can't stop halfway when Fleet closes.
const SET = `powercfg -setacvalueindex SCHEME_CURRENT SUB_PROCESSOR PERFBOOSTMODE "$1" &&
powercfg -setdcvalueindex SCHEME_CURRENT SUB_PROCESSOR PERFBOOSTMODE "$2" &&
powercfg -setactive SCHEME_CURRENT &&
powercfg -qh SCHEME_CURRENT SUB_PROCESSOR PERFBOOSTMODE`;
const OFF = { ac: 0, dc: 0 }, USUAL = { ac: 2, dc: 2 }; // 2 is what Windows comes with
const SAVED = "fleet.turbo"; // machine → the modes it had when Fleet turned turbo off

export const changing = new Set();

// Turns a Windows machine's turbo boost on or off; throws when it stays as it was.
export async function setTurbo(machine, on) {
  if (changing.has(machine)) return;
  changing.add(machine);
  try {
    const had = LAST.get(machine)?.boost, saved = shared(SAVED) ?? {};
    if (!on && had?.ac) setShared(SAVED, { ...saved, [machine]: had });
    const { ac, dc } = on ? saved[machine] ?? USUAL : OFF;
    const r = await exec("sh", ["-c", SET, "turbo", String(ac), String(dc)], { on: machine, timeout: 30000 });
    const boost = readBoost(r.stdout);
    const why = r.code === 0 ? "" : (r.stderr || r.stdout).trim().split("\n")[0];
    if (!boost || boost.ac > 0 !== on) throw new Error(why || "Windows kept its setting");
    LAST.set(machine, { ...LAST.get(machine), boost, turbo: on });
  } finally { changing.delete(machine); }
}
