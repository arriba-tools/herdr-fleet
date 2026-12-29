import { exec } from "herdr";
import { parseInstances, awsError } from "./model.js";

export const EC2_EVERY = 5 * 60000;
export const EC2 = { names: null, read: new Map() }; // name → {name, list, at, error, fix}
let started = 0;

const QUERY = "Reservations[].Instances[].{id:InstanceId,type:InstanceType,state:State.Name,since:LaunchTime,reason:StateTransitionReason,zone:Placement.AvailabilityZone,life:InstanceLifecycle,name:Tags[?Key=='Name']|[0].Value}";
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
    } catch (e) { failed(String(e?.message ?? e)); }
  }));
  return true;
}
