import { exec, setShared, shared, window } from "herdr";
import { JIRA_DAYS, parseJira } from "./model.js";

const JIRA_EVERY = 2 * 60000;
const QUERY = JSON.stringify({
  jql: `(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser()) AND updated >= -${JIRA_DAYS}d ORDER BY updated DESC`,
  fields: ["summary", "status", "comment", "assignee", "creator", "created"], expand: "changelog", maxResults: 50,
});
const MISSING = 127;
// Herdr's PATH lacks cargo's folder.
const FIND = `PATH="$PATH:$HOME/.cargo/bin"; command -v jira-arriba >/dev/null || exit ${MISSING}; `;
// bash hands curl the login as a file, which keeps it out of the process list.
const SEARCH = `curl -sS --compressed -m 25 -H @<(jira-arriba auth token --header) -H 'Content-Type: application/json' -d "$2" "$1/search/jql"`;

export const JIRA = { list: null, site: null, error: null, turn: 0 };
let started = 0;

// Jira keeps no unread list, so what was opened or dismissed is saved here: issue key → its last change by then.
const read = () => shared("fleet.jiraRead") ?? {};

async function fetchJira() {
  const bash = (script, ...args) => exec("bash", ["-c", FIND + script, "jira", ...args], { timeout: 30000 });
  const login = await bash("jira-arriba auth status --json");
  if (login.code === MISSING) return;
  if (login.code !== 0) throw new Error("signed out; run jira-arriba auth login");
  const { accountId: me, cloudId, site, source } = JSON.parse(login.stdout);
  const base = /oauth/.test(source) ? `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3` : `https://${site}/rest/api/3`;
  const r = await bash(SEARCH, base, QUERY);
  const list = parseJira(r.stdout, { me, site, now: Date.now(), read: read() });
  if (!list) throw new Error((r.stderr || r.stdout || "no answer").trim().split("\n")[0].slice(0, 120));
  Object.assign(JIRA, { list, site, error: null });
}

export async function readJira() {
  if (Date.now() - started < JIRA_EVERY - 5000 || window()?.visible === false) return;
  started = Date.now();
  try { await fetchJira(); } catch (e) { JIRA.error = String(e?.message ?? e).split("\n")[0]; }
  JIRA.turn++;
}

export function markJiraRead(items) {
  const old = Date.now() - 2 * JIRA_DAYS * 86400000;
  const kept = Object.entries(read()).filter(([, at]) => at > old);
  setShared("fleet.jiraRead", Object.fromEntries([...kept, ...items.map((n) => [n.repo, n.at])]));
  const gone = new Set(items.map((n) => n.id));
  JIRA.list = JIRA.list?.filter((n) => !gone.has(n.id)) ?? null;
  JIRA.turn++;
}
