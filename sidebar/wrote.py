"""Lists the files a Claude Code agent wrote and the links it gave in the last 7 days, newest first, as JSON.

A file counts when an edit tool wrote it, or when it last changed while one of the agent's commands
ran and the command names it or it is in the agent's folder or scratchpad.
Arguments: the agent's process ID, its folder and its terminal's title."""
import bisect
import glob
import json
import os
import re
import sys
import tempfile
import time
from datetime import datetime

pid, cwd, title = (sys.argv[1:] + [""] * 3)[:3]
DAYS = 7
TAIL = 8 << 20  # of each transcript
MASS = 20  # a command that changed more files than this ran a build or a checkout
SLACK = 2
KEEP = 300
KEEP_LINKS = 40
BUILT = {".git", "node_modules", "target", "__pycache__", ".venv", "venv", ".cache", ".next", ".tox"}
NOT_WALKED = BUILT | {"build", "dist"}
EDITS = ("Edit", "Write", "MultiEdit", "NotebookEdit")
WORD = re.compile(r"[\w.~/\\:+@%-]+")
LINK = re.compile(r"(?:\[([^\]\n]{1,80})\]\()?(https?://[^\s<>\"'`)\]}|\\*]+)")
CD = re.compile(r"(?:^|[;&|(\n])\s*cd\s+[\"']?([^\s\"';&|)]+)")

now = time.time()
cutoff = now - DAYS * 86400
home = os.path.expanduser("~")
cwd = os.path.normpath(cwd or home)
claude = os.path.join(home, ".claude")
files = {}
links = {}  # address: (when, the text it was given with)
runs = []  # (start, end, end if it was left running, command, folder)


def load(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def session():
    own = load(os.path.join(claude, "sessions", pid + ".json"))
    if own.get("sessionId"):
        return own["sessionId"]
    # On Windows the process is the shell around Claude, but the title is the session's name.
    named = [s for s in map(load, glob.glob(os.path.join(claude, "sessions", "*.json"))) if title and s.get("name") == title]
    return named[0].get("sessionId") if len(named) == 1 else None


def when(stamp):
    try:
        return datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp()
    except (AttributeError, ValueError):
        return 0


def under(folder, name, windows=os.name == "nt"):
    if windows:  # Git Bash writes D:/x as /d/x
        name = tempfile.gettempdir() + name[4:] if name.startswith("/tmp/") else re.sub(r"^/([A-Za-z])(?=/|$)", lambda m: m[1].upper() + ":/", name)
    path = os.path.normpath(os.path.join(folder, os.path.expanduser(name)))
    # Looking for a network share takes seconds, and a command's text can look like one.
    return "" if windows and path.startswith("\\\\") else path


def add(path, at):
    files[path] = max(at, files.get(path, 0))


def add_links(text, at):
    for label, url in LINK.findall(text):
        url = url.rstrip(".,;:!?")
        if not re.search(r"[${\u2026]|\.\.\.|//(www\.)?example\.", url):
            links[url] = (at, "" if label.startswith("http") else label or links.get(url, (0, ""))[1])


def scan(path, own):
    running = {}
    with open(path, "rb") as fh:
        size = os.fstat(fh.fileno()).st_size
        if size > TAIL:
            fh.seek(size - TAIL)
            fh.readline()
        for line in fh:
            if b'"tool_use' not in line and b'"tool_result"' not in line and not (own and b"://" in line):
                continue
            try:
                e = json.loads(line)
            except ValueError:
                continue
            at = when(e.get("timestamp"))
            content = (e.get("message") or {}).get("content")
            if at < cutoff or not isinstance(content, list):
                continue
            folder = e.get("cwd") or cwd
            for b in content:
                if own and b.get("type") == "text" and e.get("type") == "assistant":
                    add_links(b.get("text") or "", at)
                if b.get("type") == "tool_result" and b.get("tool_use_id") in running:
                    began, left, command, there = running.pop(b["tool_use_id"])
                    runs.append((began, at + SLACK, now if left else at + SLACK, command, there))
                if b.get("type") != "tool_use":
                    continue
                given = b.get("input") or {}
                name = given.get("file_path") or given.get("notebook_path")
                if b.get("name") in EDITS and name:
                    add(under(folder, name), at)
                elif b.get("name") in ("Bash", "PowerShell") and given.get("command"):
                    running[b["id"]] = (at - 1, given.get("run_in_background"), given["command"], folder)
    for began, _, command, there in running.values():
        runs.append((began, now, now, command, there))


changed = {}


def changed_at(path):
    if path not in changed:
        try:
            st = os.stat(path)
            changed[path] = st.st_mtime if st.st_mode & 0o170000 == 0o100000 else 0
        except (OSError, ValueError):
            changed[path] = 0
    return changed[path]


def built(path):
    return not BUILT.isdisjoint(path.replace("\\", "/").split("/"))


def read_commands(seconds):
    until = time.time() + seconds
    for began, _, end, command, folder in sorted(runs, reverse=True):
        if time.time() > until:
            return
        folders = [folder] + [under(folder, d) for d in CD.findall(command)]
        for word in set(WORD.findall(command)):
            if "/" not in word and "\\" not in word and "." not in word:
                continue
            for d in folders:
                path = under(d, word)
                if began <= changed_at(path) <= end and not built(path):
                    add(path, changed_at(path))


def walk(top, seconds, found):
    begins = [r[0] for r in runs]
    folders, until = [top], time.time() + seconds
    while folders and time.time() < until:
        try:
            entries = list(os.scandir(folders.pop()))
        except OSError:
            continue
        for e in entries:
            try:
                if e.is_dir(follow_symlinks=False):
                    if e.name not in NOT_WALKED:
                        folders.append(e.path)
                    continue
                at = e.stat(follow_symlinks=False).st_mtime if e.is_file(follow_symlinks=False) else 0
            except OSError:
                continue
            if at < cutoff:
                continue
            last = bisect.bisect_right(begins, at) - 1
            for i in range(last, max(-1, last - 40), -1):
                if at <= runs[i][1]:
                    found.setdefault(i, []).append((e.path, at))
                    break


sid = session()
scratch = []
if sid:
    projects = os.path.join(claude, "projects", "*", sid)
    for path in glob.glob(projects + ".jsonl"):
        scan(path, True)
    for path in glob.glob(os.path.join(projects, "subagents", "**", "*.jsonl"), recursive=True):
        if os.stat(path).st_mtime >= cutoff:
            scan(path, False)
    runs.sort(key=lambda r: r[:2])
    read_commands(0.5)
temp = sorted({os.path.realpath(p) for p in (tempfile.gettempdir(), "/tmp") if os.path.isdir(p)})
if runs:
    for t in temp:
        scratch += [p for p in glob.glob(os.path.join(t, "claude*", "*", sid, "scratchpad")) if p not in scratch]
    found = {}
    if cwd != home:
        walk(cwd, 0.5, found)
    for p in scratch:
        walk(p, 0.2, found)
    for group in found.values():
        if len(group) <= MASS:
            for path, at in group:
                add(path, at)

records = [os.path.realpath(os.path.join(claude, "projects")) + os.sep] + [os.path.join(os.path.dirname(p), "tasks") + os.sep for p in scratch]
real = {}
for path, at in files.items():
    place = os.path.realpath(path)
    if changed_at(path) and not place.startswith(tuple(records)):
        real[place] = max(at, real.get(place, 0))
newest = sorted(real.items(), key=lambda f: -f[1])
given = sorted(links.items(), key=lambda link: -link[1][0])[:KEEP_LINKS]
print(json.dumps({"home": home, "scratch": scratch, "links": [
    {"url": url, "at": int(at * 1000), "label": label} for url, (at, label) in given], "files": [
    {"path": path, "at": int(at * 1000)} for path, at in newest[:KEEP]]}))
