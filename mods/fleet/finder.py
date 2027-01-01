"""Says how close each Claude Code agent on this machine is to a pull request, as JSON by address: whether its
folder is a clone of the repository, or of a fork of it, and how often its transcript names the pull request.
Given the folders that terminals are in, it also says where a clone is, in one of them or beside one.
Argument: {"repo", "number", "agents": [{"address", "pid", "cwd", "title"}], "folders"} as JSON."""
import glob
import json
import os
import re
import subprocess
import sys

asked = json.loads(sys.argv[1])
TAIL, CHUNK = 256 << 20, 8 << 20  # of each transcript, read from its end
claude = os.path.join(os.path.expanduser("~"), ".claude")
CLONE = re.compile(r"github\.com[:/]" + re.escape(asked["repo"]) + r"(\.git)?/?\s", re.I)
LINK = "github.com/{repo}/pull/{number}".format(**asked).encode()


def load(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


sessions = {os.path.basename(p)[:-5]: load(p) for p in glob.glob(os.path.join(claude, "sessions", "*.json"))}


def transcripts(pid, title):
    own = sessions.get(str(pid))
    if not own:  # on Windows the process is the shell around Claude, but the title is the session's name
        same = [s for s in sessions.values() if title and s.get("name") == title]
        own = same[0] if len(same) == 1 else {}
    return glob.glob(os.path.join(claude, "projects", "*", own["sessionId"] + ".jsonl")) if own.get("sessionId") else []


def named(path):
    count, rest = 0, b""
    try:
        with open(path, "rb") as fh:
            fh.seek(max(0, os.fstat(fh.fileno()).st_size - TAIL))
            while True:
                block = fh.read(CHUNK)
                text = rest + block
                last = len(text) if not block else len(text) - len(LINK)  # a link may go on in the next block
                at = text.find(LINK)
                while 0 <= at < last:
                    count += not text[at + len(LINK):at + len(LINK) + 1].isdigit()
                    at = text.find(LINK, at + 1)
                if not block:
                    return count
                rest = text[max(0, last):]
    except OSError:
        return count


clones = {}


def clone(folder):
    if folder not in clones:
        try:
            r = subprocess.run(["git", "-C", folder, "remote", "-v"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=3)
            clones[folder] = bool(CLONE.search(r.stdout.decode("utf-8", "replace")))
        except (OSError, subprocess.SubprocessError):
            clones[folder] = False
    return clones[folder]


def nearest(folders):
    home, own = os.path.expanduser("~"), asked["repo"].split("/")[1].lower()
    beside = set(folders)
    for top in {os.path.dirname(f) for f in folders} - {"/", os.path.dirname(home)}:
        try:
            beside.update(os.path.join(top, name) for name in os.listdir(top))
        except OSError:
            pass
    found = []
    for folder in beside:
        try:
            with open(os.path.join(folder, ".git", "config"), encoding="utf-8", errors="replace") as fh:
                if CLONE.search(fh.read()):
                    found.append((folder not in folders, os.path.basename(folder).lower() != own, folder))
        except OSError:
            pass
    return min(found)[2] if found else None


print(json.dumps({"agents": {a["address"]: {
    "clone": bool(a["cwd"]) and clone(a["cwd"]),
    "named": sum(map(named, transcripts(a["pid"], a["title"]))),
} for a in asked["agents"]}, "folder": nearest(asked.get("folders") or [])}))
