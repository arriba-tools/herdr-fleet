import { exec, setShared, shared, window } from "herdr";
import { jiraLoginError, jiraShown, jiraView, parseJira } from "./model.js";

const JIRA_EVERY = 2 * 60000, RETRY_MS = 30000;
const query = (days) => JSON.stringify({
  jql: `(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser()) AND updated >= -${days}d ORDER BY updated DESC`,
  fields: ["summary", "status", "comment", "assignee", "reporter", "creator", "created"], expand: "changelog", maxResults: 50,
});
const MISSING = 127;
// Herdr's PATH lacks cargo's folder.
const FIND = `PATH="$PATH:$HOME/.cargo/bin"; command -v jira-arriba >/dev/null || exit ${MISSING}; `;
// bash hands curl the login as a file, which keeps it out of the process list.
const SEARCH = `curl -sS --compressed -m 25 -H @<(jira-arriba auth token --header) -H 'Content-Type: application/json' -d "$2" "$1/search/jql"`;

const MARK = 'jira-arriba inbox read "$@"';
const bash = (script, ...args) => exec("bash", ["-c", FIND + script, "jira", ...args], { timeout: 30000 });

export const JIRA = { list: null, site: null, error: null, why: null, refused: null, turn: 0 };
let started = 0;
let failures = 0;
// Issues whose notifications are yet to be marked read in Jira.
const unsent = new Set();
let sending = false;

// Jira's own notifications don't match these rows, so what was opened or dismissed is saved here: issue key → its last change by then.
const read = () => shared("fleet.jiraRead") ?? {};
export const view = () => jiraView(shared("fleet.jiraView"));
export const jiraList = () => JIRA.list && jiraShown(JIRA.list, view(), Date.now());

async function fetchJira() {
  const login = await bash("jira-arriba auth status --json");
  if (login.code === MISSING) return;
  if (login.code !== 0) throw jiraLoginError(login.stdout, login.stderr);
  const { accountId: me, cloudId, site, source } = JSON.parse(login.stdout);
  const base = /oauth/.test(source) ? `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3` : `https://${site}/rest/api/3`;
  const { days } = view();
  const r = await bash(SEARCH, base, query(days));
  if (days !== view().days) return; // a newer search is running
  const list = parseJira(r.stdout, { me, site, now: Date.now(), days, read: read() });
  if (!list) throw new Error((r.stderr || r.stdout || "no answer").trim().split("\n")[0].slice(0, 120));
  for (const n of list) unsent.delete(n.repo); // it has news since
  Object.assign(JIRA, { list, site, error: null, why: null });
}

// Marks the issues read in Jira, one call at a time since each reads the whole inbox. What fails is
// sent again after the next search.
async function sendRead() {
  if (sending || !unsent.size) return;
  sending = true;
  const keys = [...unsent];
  let r;
  try { r = await bash(MARK, ...keys); } catch (e) { r = { code: 1, stderr: String(e?.message ?? e) }; }
  sending = false;
  JIRA.turn++;
  if (r.code !== 0) {
    const text = (r.stderr || r.stdout || "jira-arriba failed").trim();
    JIRA.refused = /unrecognized subcommand/.test(text) ? "jira-arriba is too old; run jira-arriba upgrade" : text.split("\n")[0];
    return;
  }
  JIRA.refused = null;
  for (const key of keys) unsent.delete(key);
  await sendRead();
}

export async function readJira() {
  if (Date.now() - started < JIRA_EVERY - 5000 || window()?.visible === false) return;
  started = Date.now();
  try {
    await fetchJira();
    failures = 0;
  } catch (e) {
    const { text, why, brief } = e?.text ? e : { text: String(e?.message ?? e).split("\n")[0], why: null, brief: true };
    failures++;
    if (brief) started -= JIRA_EVERY - RETRY_MS;
    // A blip that the next try gets over needs no notice while there is a list to show.
    if (!brief || !JIRA.list || failures > 1) Object.assign(JIRA, { error: text, why });
  }
  JIRA.turn++;
  await sendRead();
}

export function setView(patch) {
  setShared("fleet.jiraView", { ...view(), ...patch });
  JIRA.turn++;
  if (patch.days) { started = 0; readJira(); }
}

// Hides the issues at once, and they stay hidden if Jira refuses to mark them read.
export async function markJiraRead(items) {
  const old = Date.now() - 14 * 86400000;
  const kept = Object.entries(read()).filter(([, at]) => at > old);
  setShared("fleet.jiraRead", Object.fromEntries([...kept, ...items.map((n) => [n.repo, n.at])]));
  const gone = new Set(items.map((n) => n.id));
  JIRA.list = JIRA.list?.filter((n) => !gone.has(n.id)) ?? null;
  JIRA.turn++;
  for (const n of items) unsent.add(n.repo);
  await sendRead();
}
