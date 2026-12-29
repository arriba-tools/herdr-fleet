import { exec } from "herdr";
import { parseSprites, parseBilling } from "./model.js";

export const SPRITES_EVERY = 15 * 60000;
export const BILL_EVERY = 60 * 60000;
export const SPRITES = { list: null, at: 0, org: null, bill: null };
let started = 0;
let billed = 0;

const fly = (...args) => exec("sh", ["-c", 'PATH="$HOME/.fly/bin:$PATH" exec fly "$@"', "fly", ...args], { timeout: 60000 });

// Fly's API, not the sprites themselves, so a cold sprite stays cold.
export async function readSprites() {
  const now = Date.now();
  if (now - started < SPRITES_EVERY - 10000) return false;
  started = now;
  try {
    const r = await fly("sprites", "list", "--json");
    const list = r.code === 0 ? parseSprites(r.stdout) : null;
    if (list) Object.assign(SPRITES, { list, at: Date.now(), org: JSON.parse(r.stdout).org?.name ?? null });
    return Boolean(list);
  } catch { return false; }
}

// The month's bill for the organization that owns the sprites.
export async function readBilling() {
  const now = Date.now();
  if (!SPRITES.org || now - billed < BILL_EVERY - 10000) return false;
  billed = now;
  try {
    const [bill, usage] = await Promise.all([
      fly("billing", "-o", SPRITES.org, "--json"),
      fly("billing", "usage", "-o", SPRITES.org, "--json"),
    ]);
    const read = bill.code === 0 && usage.code === 0 ? parseBilling(bill.stdout, usage.stdout) : null;
    if (read) SPRITES.bill = read;
    return Boolean(read);
  } catch { return false; }
}
