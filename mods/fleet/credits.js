import { appHome, exec, readTextFile } from "herdr";
import { parseCredits } from "./model.js";

const EVERY = 10 * 60000;
const API = "https://openrouter.ai/api/v1";
// Prepaid OpenRouter accounts by name: { left, total, month, day, at, error }.
export const CREDITS = new Map();
const keys = new Map(); // command → the key it printed, kept only here
let started = 0;

async function keyFrom(command) {
  if (!keys.has(command)) {
    const r = await exec("bash", ["-c", command], { timeout: 30000 });
    const key = r.stdout.trim();
    if (r.code !== 0 || !key) throw new Error(r.stderr.trim().split("\n")[0] || "its command printed no key");
    keys.set(command, key);
  }
  return keys.get(command);
}

async function readAccount(command) {
  const headers = { Authorization: `Bearer ${await keyFrom(command)}` };
  const [credits, key] = await Promise.all(["credits", "key"].map(async (path) => {
    const r = await fetch(`${API}/${path}`, { headers });
    if (r.status === 401) { keys.delete(command); throw new Error("OpenRouter refused the key"); }
    return r.ok ? r.json() : null; // only some keys may read the balance
  }));
  const found = parseCredits(credits, key);
  if (!found) throw new Error("OpenRouter gave no balance");
  return found;
}

// Reads the accounts named in fleet-credits.json, each with a command that prints its key.
export async function readCredits() {
  if (Date.now() - started < EVERY) return false;
  started = Date.now();
  let accounts = {};
  try { accounts = JSON.parse((await readTextFile(`${appHome()}/fleet-credits.json`)) ?? "{}"); } catch { return false; }
  for (const name of CREDITS.keys()) if (!(name in accounts)) CREDITS.delete(name);
  await Promise.all(Object.entries(accounts).map(async ([name, command]) => {
    try { CREDITS.set(name, { ...(await readAccount(command)), at: Date.now(), error: null }); } catch (e) { CREDITS.set(name, { ...CREDITS.get(name), error: String(e?.message ?? e) }); }
  }));
  return true;
}
