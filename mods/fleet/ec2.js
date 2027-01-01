import { exec, shared, setShared } from "herdr";
import { parseInstances, parseCost, awsError } from "./model.js";
import { readPrices } from "./prices.js";

export const EC2_EVERY = 5 * 60000;
export const COST_EVERY = 6 * 3600000;
export const EC2 = { names: null, read: new Map() }; // name → {name, list, at, error, fix}
let started = 0;
let costing = false;

const QUERY = "Reservations[].Instances[].{id:InstanceId,type:InstanceType,state:State.Name,since:LaunchTime,reason:StateTransitionReason,zone:Placement.AvailabilityZone,life:InstanceLifecycle,op:UsageOperation,tenancy:Placement.Tenancy,name:Tags[?Key=='Name']|[0].Value}";
const STATES = "Name=instance-state-name,Values=pending,running,stopping,stopped,shutting-down";

export const profile = (name) => EC2.read.get(name) ?? { name, list: [], at: 0 };

// The instances of each AWS CLI profile not in `off`, in its own region. One that fails keeps its last list.
export async function readInstances(off, force = false) {
  const now = Date.now();
  if (!force && now - started < EC2_EVERY - 10000) return false;
  started = now;
  try {
    const r = await exec("aws", ["configure", "list-profiles"]);
    if (r.code !== 0) return false;
    EC2.names = r.stdout.split("\n").map((s) => s.trim()).filter(Boolean);
  } catch { return false; }
  await Promise.all(EC2.names.filter((name) => !off.includes(name)).map(async (name) => {
    const failed = (text) => EC2.read.set(name, { ...profile(name), ...awsError(text, name) });
    try {
      const r = await exec("aws", ["ec2", "describe-instances", "--profile", name, "--filters", STATES, "--query", QUERY, "--output", "json"], { timeout: 60000 });
      const list = r.code === 0 ? parseInstances(r.stdout, name) : null;
      if (list) EC2.read.set(name, { name, list, at: Date.now() });
      else failed(r.stderr || r.stdout);
      if (list) await readPrices(list, name);
    } catch (e) { failed(String(e?.message ?? e)); }
  }));
  return true;
}

const COST_FILTER = JSON.stringify({ And: [
  { Dimensions: { Key: "SERVICE", Values: ["Amazon Elastic Compute Cloud - Compute", "EC2 - Other"] } },
  { Not: { Dimensions: { Key: "RECORD_TYPE", Values: ["Credit", "Refund"] } } },
] });

// Saved: each profile's account, and per account its months, when they were read, and the last attempt.
export const costs = () => shared("fleet.ec2cost") ?? { profiles: {}, accounts: {} };

async function askCost(name) {
  const now = new Date();
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  const period = `Start=${day(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))},End=${day(now.getTime() + 86400000)}`;
  try {
    const r = await exec("aws", ["ce", "get-cost-and-usage", "--profile", name, "--region", "us-east-1", "--time-period", period, "--granularity", "MONTHLY",
      "--metrics", "UnblendedCost", "UsageQuantity", "--group-by", "Type=DIMENSION,Key=SERVICE", "Type=DIMENSION,Key=USAGE_TYPE",
      "--filter", COST_FILTER, "--output", "json"], { timeout: 60000 });
    const months = r.code === 0 ? parseCost(r.stdout) : null;
    return months ? { months, read: Date.now(), error: null } : { error: awsError(r.stderr || r.stdout, name).error };
  } catch (e) { return { error: awsError(String(e?.message ?? e), name).error }; }
}

// AWS charges $0.01 a request. Readings are saved, so a restart doesn't buy one again, a failed one
// waits its turn too, and profiles on the same account share one.
export async function readCosts(off) {
  if (costing || !EC2.names) return false;
  costing = true;
  let changed = false;
  try {
    for (const name of EC2.names.filter((n) => !off.includes(n) && profile(n).at && !profile(n).error)) {
      if (Date.now() - (costs().profiles[name]?.at ?? 0) < COST_EVERY) continue;
      const who = await exec("aws", ["sts", "get-caller-identity", "--profile", name, "--query", "Account", "--output", "text"]);
      const account = who.code === 0 ? who.stdout.trim() : "";
      if (!account) continue;
      const { profiles, accounts } = costs();
      const old = accounts[account];
      const next = old && Date.now() - old.at < COST_EVERY ? old : { ...old, ...(await askCost(name)), at: Date.now() };
      setShared("fleet.ec2cost", { profiles: { ...profiles, [name]: { account, at: next.at } }, accounts: { ...accounts, [account]: next } });
      changed = true;
    }
  } catch {} finally { costing = false; }
  return changed;
}
