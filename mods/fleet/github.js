import { exec } from "herdr";
import { parseNotifications } from "./model.js";

export const GITHUB_EVERY = 60000;
export const GITHUB = { list: null, at: 0, error: null };
let started = 0;

// Unread notifications through gh, which already holds the login.
export async function readGithub(force = false) {
  const now = Date.now();
  if (!force && now - started < GITHUB_EVERY - 5000) return false;
  started = now;
  try {
    const r = await exec("gh", ["api", "notifications?per_page=50"], { timeout: 30000 });
    const list = r.code === 0 ? parseNotifications(r.stdout) : null;
    if (list) Object.assign(GITHUB, { list, at: Date.now(), error: null });
    else GITHUB.error = (r.stderr || r.stdout || "gh failed").trim().split("\n")[0];
  } catch (e) {
    GITHUB.error = String(e?.message ?? e).split("\n")[0];
  }
  return true;
}
