import { appHome, closeOverlay, openOverlay, readTextFile, settings, terminals } from "herdr";
import { makePreviews, python } from "./actions.js";
import { MOD } from "./status.js";
import { readThreads } from "./threads.js";
import { ACROSS, IN_VIEW, machineOf, parseWrote } from "./view.js";

export const WIDTH = 500;
const READ_MS = 300, REST_MS = 1000, LEAVE_MS = 300;
const FRESH_MS = 20000;

// The open list, and what the pointer is over: an agent's address or "list". Every copy of this mod shares it.
const OPEN = { overlay: null, address: null, over: null, row: null, hushed: false };
const WROTE = new Map(); // agent address → { at, lists }
let script = null;

export const wrote = (address) => Boolean(WROTE.get(address)?.lists);
export const listsOf = (address) => WROTE.get(address)?.lists;

async function readWrote(address) {
  const had = WROTE.get(address);
  if (had && Date.now() - had.at < FRESH_MS) return had.reading;
  const entry = { at: Date.now(), lists: had?.lists ?? null };
  WROTE.set(address, entry);
  entry.reading = (async () => {
    const k = terminals().find((k) => k.address === address);
    if (!k) return;
    script ??= await readTextFile(`${appHome()}/mods/${MOD}/wrote.py`);
    const cwd = k.foreground?.cwd ?? k.cwd ?? "";
    entry.lists = parseWrote(await python(machineOf(address), script, [String(k.foreground?.pid ?? k.pid), cwd, k.title ?? ""], 15000), cwd, Boolean(machineOf(address)));
  })();
  return entry.reading;
}

export function close() {
  if (OPEN.overlay) closeOverlay(OPEN.overlay);
  OPEN.overlay = OPEN.address = null;
}

// A list left open by a reload of this mod is nobody's, so it closes itself.
export const closeStray = (overlay) => { if (OPEN.overlay !== overlay) closeOverlay(overlay); };

// A click on an agent keeps its list shut until the pointer comes back.
export function hush() {
  OPEN.hushed = true;
  close();
}

export const place = (e) => { OPEN.row = e.bounds; };

function open(agent) {
  if (OPEN.over !== agent.address || OPEN.hushed || OPEN.address === agent.address || !OPEN.row || !wrote(agent.address)) return;
  close();
  const zoom = settings().zoom || 1;
  OPEN.address = agent.address;
  OPEN.overlay = openOverlay({ mod: MOD, kind: "window", frame: "none", width: WIDTH, height: 1, at: { x: OPEN.row.x + OPEN.row.width + 10 * zoom, y: 0 },
    props: { menu: "files", agent, top: OPEN.row.y / zoom } });
  const { output, links } = listsOf(agent.address);
  makePreviews(machineOf(agent.address), output.items.slice(0, IN_VIEW + ACROSS));
  readThreads(links.items);
}

function left(cx) {
  cx.timer.after(LEAVE_MS, () => { if (OPEN.over !== "list" && OPEN.over !== OPEN.address) close(); });
}

// Follows the pointer on and off the list itself.
export function onList(cx, over) {
  if (over) OPEN.over = "list";
  else {
    if (OPEN.over === "list") OPEN.over = null;
    left(cx);
  }
}

// Lists what an agent wrote once the pointer has rested on it.
export function rest(cx, over, agent) {
  if (!over) {
    if (OPEN.over === agent.address) OPEN.over = null;
    return left(cx);
  }
  OPEN.over = agent.address;
  OPEN.hushed = false;
  const began = Date.now();
  cx.timer.after(READ_MS, (cx) => {
    if (OPEN.over !== agent.address) return;
    cx.spawn(async (cx) => {
      await readWrote(agent.address);
      cx.notify();
      cx.timer.after(Math.max(0, REST_MS - (Date.now() - began)), () => open(agent));
    });
  });
}
