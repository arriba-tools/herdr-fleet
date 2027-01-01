import { appHome, exec, notify, run, spaces, writeTextFile } from "herdr";
import { base64 } from "./base64.js";
import { ACROSS } from "./view.js";

const COPY_MOST = 30e6, PREVIEW_MOST = 3e6;
const PART = 750000; // a multiple of 3, so its base64 joins up, and under the 1 MiB that writeTextFile takes
const pythons = new Map(); // machine → the name Python has there

export async function python(machine, code, args, timeout) {
  const run = `import base64;exec(base64.b64decode('${base64(code)}'))`;
  for (const name of pythons.has(machine) ? [pythons.get(machine)] : ["python3", "python"]) {
    try {
      const r = await exec(name, ["-c", run, ...args], { timeout, ...(machine ? { on: machine } : {}) });
      if (r.code !== 0) continue;
      pythons.set(machine, name);
      return r.stdout;
    } catch {}
  }
  return null;
}

const warn = (title, body) => notify({ title, body, level: "warning" });

const SHOW = `set -e
path=$1
case "$2" in
  output) case "$path" in
    *.svg|*.SVG) app=$(osascript -l JavaScript -e 'ObjC.import("AppKit"); $.NSWorkspace.sharedWorkspace.URLForApplicationToOpenURL($.NSURL.URLWithString("https://example.com")).path.js')
      open -a "$app" "$path" ;;
    *) open "$path" ;;
    esac ;;
  folder) case "\${path##*/}" in ?*.*) open -R "$path" ;; *) open "$path" ;; esac ;; # opening an app's folder would run it
  *) open -R "$path" ;;
esac`;

async function show(path, how) {
  try {
    const r = await exec("bash", ["-c", SHOW, "show", path, how]);
    if (r.code !== 0) warn("Can't open it", (r.stderr || r.stdout).trim().split("\n")[0]);
  } catch (e) { warn("Can't open it", String(e?.message ?? e)); }
}

const SEND = `import base64, os, sys
with open(sys.argv[1], "rb") as fh:
    fh.seek(int(sys.argv[2]))
    print(os.fstat(fh.fileno()).st_size, base64.b64encode(fh.read(${PART})).decode())`;
const JOIN = 'cd "$1" && cat .part??? | base64 -d > "./$2" && for f in .part???; do : > "$f"; done';

const copies = new Map(); // "machine path time" → the path of its copy here

async function fetchCopy(machine, { path, name }, most) {
  const read = async (part) => {
    const [size, data = ""] = (await python(machine, SEND, [path, String(part * PART)], 30000))?.trim().split(" ") ?? [];
    if (size === undefined) throw new Error(`${name} can't be read on ${machine}`);
    return { size: Number(size), data };
  };
  const first = await read(0);
  if (first.size > most) throw new Error(`${name} is too big to copy from ${machine}`);
  const folder = await tempFolder();
  const save = (part, data) => writeTextFile(`${folder}/.part${String(part).padStart(3, "0")}`, data, null);
  await save(0, first.data);
  const parts = Array.from({ length: Math.max(0, Math.ceil(first.size / PART) - 1) }, (_, i) => i + 1);
  await Promise.all([1, 2, 3, 4].map(async () => { while (parts.length) { const part = parts.shift(); await save(part, (await read(part)).data); } }));
  const r = await exec("bash", ["-c", JOIN, "copy", folder, name]);
  if (r.code !== 0) throw new Error(r.stderr.trim());
  return `${folder}/${name}`;
}

// The path here of a file on another machine, copied when it isn't yet.
export function copyFrom(machine, item, most = COPY_MOST) {
  const key = `${machine} ${item.path} ${item.at}`;
  if (!copies.has(key)) {
    const copy = fetchCopy(machine, item, most);
    copies.set(key, copy);
    copy.catch(() => copies.delete(key));
  }
  return copies.get(key);
}

export async function showOutput(machine, item) {
  if (!machine) return show(item.path, "output");
  try {
    const path = await copyFrom(machine, item);
    await exec("chmod", ["444", path]); // so that nobody edits the copy by mistake
    await show(path, "output");
  } catch (e) { warn("Can't open it", String(e?.message ?? e)); }
}

export const reveal = (item) => show(item.path, "reveal");
export const openLink = (url) => exec("open", [url]).catch(() => {});

// The file itself, as Finder copies one, with its path for where only text can go.
const CLIP = `ObjC.import("AppKit");
function run([path]) {
  const item = $.NSPasteboardItem.alloc.init, board = $.NSPasteboard.generalPasteboard;
  item.setStringForType($.NSURL.fileURLWithPath(path).absoluteString, "public.file-url");
  item.setStringForType(path, "public.utf8-plain-text");
  board.clearContents;
  if (!board.writeObjects($([item]))) throw new Error("the clipboard refused it");
}`;

const TEXT = `ObjC.import("AppKit");
function run([text]) {
  const board = $.NSPasteboard.generalPasteboard;
  board.clearContents;
  if (!board.setStringForType(text, "public.utf8-plain-text")) throw new Error("the clipboard refused it");
}`;
const clip = (script, text) => exec("osascript", ["-l", "JavaScript", "-e", script, text]);

// Puts a file, or a link's address, on the clipboard and says whether that worked.
export async function toClipboard(machine, item) {
  try {
    let r;
    if (item.url) r = await clip(TEXT, item.url);
    else {
      const path = machine ? await copyFrom(machine, item) : item.path;
      if ((await exec("test", ["-e", path])).code !== 0) throw new Error(`${item.name} is gone`);
      if (machine) await exec("chmod", ["644", path]);
      r = await clip(CLIP, path);
    }
    if (r.code !== 0) throw new Error(r.stderr.trim());
    return true;
  } catch (e) {
    warn("Can't copy it", String(e?.message ?? e));
    return false;
  }
}

// A terminal in a folder on another machine: in the agent's space, or else one on that machine.
function terminalAt(machine, folder, space) {
  const there = spaces().filter((s) => s.machine === machine);
  const id = (there.find((s) => s.id === space) ?? there[0])?.id;
  if (id) run("tab.new", { space: id, folder });
  else run("space.new", { machine, folder });
}

export function openFolder(machine, path, space) {
  if (machine) terminalAt(machine, path, space);
  else show(path, "folder");
}

// Herdr shows only pictures under its own folder, so a link there leads to a temporary one.
const LINK = "fleet-previews";
const PREVIEW = `path=$1 out=$2
case "$path" in
  *.[pP][dD][fF]|*.[hH][tT][mM]*|*.[mM][pP]4|*.[mM][oO][vV])
    made=$(mktemp -d -t herdr-fleet) && perl -e 'alarm 5; exec @ARGV' qlmanage -t -s 480 -o "$made" "$path" >/dev/null 2>&1
    mv "$made"/*.png "$out" ;;
  *) sips -s format png --resampleWidth 360 "$path" --out "$out" >/dev/null ;;
esac && sips -g pixelWidth -g pixelHeight -g hasAlpha "$out" | awk '/:/ { print $2 }'`;
export const PREVIEWS = { of: new Map(), turn: 0 }; // "machine path time" → { image, w, h, clear }, or null until or unless there is one
const KEPT = 200;
let folder = null;

const previewKey = (machine, item) => `${machine ?? ""} ${item.path} ${item.at}`;
export const preview = (machine, item) => PREVIEWS.of.get(previewKey(machine, item));

async function tempFolder() {
  return (await exec("mktemp", ["-d", "-t", "herdr-fleet"])).stdout.trim();
}

async function previewFolder() {
  const made = await tempFolder();
  await exec("ln", ["-sfn", made, `${appHome()}/${LINK}`]);
  return made;
}

async function makePreview(machine, item) {
  const key = previewKey(machine, item);
  if (PREVIEWS.of.has(key) || /\.(mp3|wav|m4a|webm)$/i.test(item.name)) return;
  PREVIEWS.of.set(key, null);
  if (PREVIEWS.of.size > KEPT) PREVIEWS.of.delete(PREVIEWS.of.keys().next().value);
  try {
    const name = `${PREVIEWS.turn++}-${Date.now()}.png`;
    folder ??= previewFolder();
    const out = `${await folder}/${name}`;
    const path = machine ? await copyFrom(machine, item, PREVIEW_MOST) : item.path;
    const r = await exec("bash", ["-c", PREVIEW, "preview", path, out], { timeout: 10000 });
    const [w, h, alpha] = r.stdout.trim().split("\n");
    if (r.code === 0 && Number(w) && Number(h)) PREVIEWS.of.set(key, { image: `${LINK}/${name}`, w: Number(w), h: Number(h), clear: alpha === "yes" });
  } catch {}
  PREVIEWS.turn++;
}

// A row at a time, so that a slow machine finishes the first ones in time.
export async function makePreviews(machine, items) {
  for (let i = 0; i < items.length; i += ACROSS) await Promise.all(items.slice(i, i + ACROSS).map((item) => makePreview(machine, item)));
}
