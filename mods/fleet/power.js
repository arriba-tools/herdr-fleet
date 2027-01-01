import { appHome, exec, readTextFile, setShared, shared, writeTextFile } from "herdr";
import { LAST } from "./cpu.js";
import { addPower, dayOf, monthlyCost, utilityOf, wattsOf } from "./model.js";

const EVERY = 60000, CONFIG_EVERY = 5 * 60000, STALE_MS = 2 * 60000;
// The price of a kWh in dollars and what it is, the ZIP code it came from, and other machines' watts.
export const POWER = { rate: null, plan: "", zip: "", machines: {}, log: null };
let configAt = 0, ticked = 0;

const file = () => `${appHome()}/fleet-power.json`;
const use = (c) => Object.assign(POWER, { rate: Number(c.rate) || null, plan: c.plan ?? "", zip: c.zip ?? "", machines: c.machines ?? {} });
async function readConfig() { use(JSON.parse((await readTextFile(file())) ?? "{}")); }

export async function setPrice(patch) {
  const text = await readTextFile(file());
  const config = { ...JSON.parse(text ?? "{}"), ...patch };
  await writeTextFile(file(), `${JSON.stringify(config, null, 2)}\n`, text);
  use(config);
  ticked = 0;
}

// The whole table comes here to be searched, so the ZIP code goes nowhere.
const TABLE = `for part in iou non_iou; do curl -fsSL -m 60 "https://data.openei.org/files/8563/$part""_zipcodes_2024.csv" | grep "^$1,"; done; exit 0`;

// Takes the price from a ZIP code, or returns why it can't.
export async function priceAt(zip) {
  const r = await exec("bash", ["-c", TABLE, "table", zip], { timeout: 130000 });
  const found = utilityOf(r.stdout);
  if (!found) return r.stderr ? "couldn't get the price table" : `no price for ${zip}`;
  await setPrice({ zip, rate: found.rate, plan: `${found.name}, average for homes in 2024` });
  return null;
}

// A machine's draw now; null when its last reading is old, as when it stopped answering.
export function watts(name) {
  const s = LAST.get(name);
  return s && Date.now() - s.at < STALE_MS ? wattsOf(s, POWER.machines[name ?? "here"]) : null;
}

// Adds up what each connected machine drew since the last minute. It counts only time that Fleet watched.
export async function tickPower(machines) {
  const now = Date.now();
  if (now - ticked < EVERY - 5000) return false;
  const secs = ticked ? Math.min(now - ticked, 2 * EVERY) / 1000 : 0;
  ticked = now;
  if (now - configAt > CONFIG_EVERY) {
    configAt = now;
    await readConfig().catch(() => { POWER.rate = null; });
  }
  if (!POWER.rate) return false;
  const up = machines.filter((m) => m.state === "connected").map((m) => m.name);
  POWER.log = addPower(POWER.log ?? shared("fleet.power"), dayOf(now), secs, up.map((name) => [name ?? "here", watts(name)]));
  if (secs) setShared("fleet.power", POWER.log);
  return true;
}

// What a machine costs a month, or all of them without a name: { cost, watts, hours, measured }.
export const powerCost = (name) => (POWER.rate && POWER.log ? monthlyCost(POWER.log, name === undefined ? null : name ?? "here", POWER.rate) : null);
// Where a machine's watts come from.
export function wattsFrom(name) {
  const s = LAST.get(name);
  return s?.watts != null ? "as the machine measures it" : s?.cpuWatts != null ? `${Math.round(s.cpuWatts)} W of it measured in its processor` : "estimated from its CPU use";
}
