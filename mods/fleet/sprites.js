import { exec } from "herdr";
import { parseSprites } from "./model.js";

export const SPRITES_EVERY = 15 * 60000;
export const SPRITES = { list: null, at: 0 };
let started = 0;

// Fly's API, not the sprites themselves, so a cold sprite stays cold.
export async function readSprites() {
  const now = Date.now();
  if (now - started < SPRITES_EVERY - 10000) return false;
  started = now;
  try {
    const r = await exec("sh", ["-c", 'PATH="$HOME/.fly/bin:$PATH" fly sprites list --json'], { timeout: 60000 });
    const list = r.code === 0 ? parseSprites(r.stdout) : null;
    if (list) Object.assign(SPRITES, { list, at: Date.now() });
    return Boolean(list);
  } catch { return false; }
}
