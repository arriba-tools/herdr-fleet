import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, closeOverlay, exec, openOverlay, props, terminals, window } from "herdr";
import { MOD } from "./status.js";
import { PULL_STATES, machineOf, missingPulls, parsePulls, parseRepo, pullQuery, pullsOf, worstPull } from "./view.js";

const TICK = 15000;
const PULLS_EVERY = 2 * 60000;
const FOLDER_EVERY = 5 * 60000;

let busy = false;
let asked = { at: 0, named: "" };
let known = [];
let found = new Map(); // agent address → its pull requests
const folders = new Map(); // "machine folder" → { at, repos, heads }

const folderOf = (k) => {
  const machine = machineOf(k.address);
  const cwd = k.foreground?.cwd ?? k.cwd;
  return cwd ? { key: `${machine ?? ""} ${cwd}`, machine, cwd } : null;
};

async function readFolder({ key, machine, cwd }) {
  let repo = { repos: [], heads: [] };
  try {
    const at = { cwd, on: machine };
    const [branch, config] = await Promise.all([
      exec("git", ["branch", "--show-current"], at),
      exec("git", ["config", "--get-regexp", "^(remote\\..*\\.url|branch\\..*\\.merge)$"], at),
    ]);
    if (config.code === 0) repo = parseRepo(branch.stdout, config.stdout);
  } catch {}
  folders.set(key, { at: Date.now(), ...repo });
}

// Each agent with every helper under it.
function families() {
  const live = terminals().filter((k) => k.state === "live");
  const byAddress = new Map(live.map((k) => [k.address, k]));
  const under = (address, seen) => live.filter((k) => k.parent === address && !seen.has(k.address))
    .flatMap((k) => { seen.add(k.address); return [k, ...under(k.address, seen)]; });
  return agents().map((a) => [a.address, [byAddress.get(a.address), ...under(a.address, new Set([a.address]))].filter(Boolean)]);
}

const workOf = (k) => ({
  texts: [k.title, ...Object.values(k.records ?? {}).map((r) => r?.title)].filter((s) => typeof s === "string" && s),
  repos: [], heads: [], ...folders.get(folderOf(k)?.key),
});

// Reads what is due and says whether any agent's pull requests changed.
async function readPulls() {
  if (busy || !window()?.visible) return false;
  busy = true;
  try {
    const all = families();
    const due = new Map(all.flatMap(([, ks]) => ks.map(folderOf)).filter(Boolean)
      .filter((f) => Date.now() - (folders.get(f.key)?.at ?? 0) > FOLDER_EVERY).map((f) => [f.key, f]));
    const queue = [...due.values()];
    await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) await readFolder(queue.pop()); }));

    const work = all.map(([address, ks]) => [address, ks.map(workOf)]);
    const named = missingPulls(work.flatMap(([, w]) => w), known.filter((p) => !p.named));
    const key = named.map((n) => `${n.repo}#${n.number}`).sort().join(" ");
    if (Date.now() - asked.at > PULLS_EVERY || key !== asked.named) {
      asked = { at: Date.now(), named: key };
      // gh fails when a named number is an issue, but still prints the rest.
      const list = parsePulls((await exec("gh", ["api", "graphql", "-f", `query=${pullQuery(named)}`])).stdout);
      const wanted = new Set(named.map((n) => `${n.repo}#${n.number}`));
      if (list) known = list.map((p) => ({ ...p, named: wanted.has(`${p.repo}#${p.number}`) }));
    }
    const next = new Map(work.map(([address, w]) => [address, pullsOf(w, known)]).filter(([, list]) => list.length));
    const changed = JSON.stringify([...next]) !== JSON.stringify([...found]);
    found = next;
    return changed;
  } catch { return false; } finally { busy = false; }
}

export function followPulls(cx) {
  const read = (cx) => cx.spawn(async (cx) => { if (await readPulls()) cx.notify(); });
  read(cx);
  cx.timer.every(TICK, read);
}

export const pullTitle = (url) => known.find((p) => p.url === url)?.title;

const open = (url) => exec("open", [url]).catch(() => {});
const about = (p) => `${p.draft ? "draft, " : ""}${PULL_STATES[p.state].text}`;
const glyph = (size) => svg(`mods/${MOD}/pull-request.svg`).size(size).flex_none();

// One icon however many there are, colored by the worst, with a count from two up.
export function pullIcon(t, address) {
  const list = found.get(address);
  if (!list) return [];
  return [h_flex().id(`pulls-${address}`).h(18).px(3).gap(2).flex_none().items_center().rounded(4)
    .text_size(11.5).text_color(t[PULL_STATES[worstPull(list)].color]).cursor_pointer().hover((s) => s.bg(t.hover))
    .tooltip(list.map((p) => `#${p.number} ${about(p)}`).join(" · "))
    .on_click((_e, cx) => {
      cx.stop_propagation();
      if (list.length === 1) open(list[0].url);
      else openOverlay({ mod: MOD, kind: "popup", width: 380, height: Math.min(10 + list.length * 31, 320), props: { menu: "pulls", pulls: list } });
    })
    .child(glyph(12))
    .when(list.length > 1, (el) => el.child(String(list.length)))];
}

export class PullMenu {
  constructor({ pulls }) { this.pulls = pulls; }

  render(t) {
    return v_flex().id("pulls-menu").w_full().max_h(320).p(5).bg(t.popover).text_size(12.8).overflow_y_scrollbar()
      .children(this.pulls.map((p) => h_flex().id(`pull-${p.repo}-${p.number}`).h(31).px(8).gap(8).rounded(7).flex_none().items_center()
        .text_color(t.foreground).cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(`${p.repo}#${p.number}`)
        .on_click(() => { closeOverlay(props().overlay); open(p.url); })
        .child(glyph(13).text_color(t[PULL_STATES[p.state].color]))
        .child(div().flex_none().text_color(t.muted).child(`#${p.number}`))
        .child(div().flex_1().min_w(0).truncate().child(p.title))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(about(p)))));
  }
}
