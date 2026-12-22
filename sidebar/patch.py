"""Patch a copy of Herdr's sheet-side mod to list each space's agents under it."""
import pathlib
import sys

EDITS = {
    "agents.js": [
        ("  rows(t, rail) {\n",
         "  rows(t, rail, under = null) {\n    this.nesting = Boolean(under);\n"),
        ("    const byPriority = !groupedBySpace();\n",
         "    const byPriority = !under && !groupedBySpace();\n"
         "    if (under) top.sort((a, b) => under.order(a.agent) - under.order(b.agent));\n"),
        ("    const pinned = top.filter(item => item.agent.pinned);\n    const rest = top.filter(item => !item.agent.pinned);\n",
         "    const pinned = under ? [] : top.filter(item => item.agent.pinned);\n    const rest = under ? top : top.filter(item => !item.agent.pinned);\n"),
        ("      return [header, ...(open ? members.flatMap(({ agent: a }) => {\n",
         "      const body = open || under ? members.flatMap(({ agent: a }) => {\n"),
        ("      }) : [])];\n    });\n",
         "      }) : [];\n      if (under) { under.out.set(id, body); return []; }\n      return [header, ...body];\n    });\n"),
        ("    const full = byPriority || a.pinned;\n",
         "    const full = byPriority || (a.pinned && !this.nesting);\n"),
    ],
    "spaces.js": [
        ('import { v_flex, h_flex } from "gpui-base";\n',
         'import { v_flex, h_flex } from "gpui-base";\nimport { agentsBySpace, nest } from "./space-agents.js";\n'),
        ("    const rows = this.ordered(sp, ms);\n",
         "    const rows = this.ordered(sp, ms);\n    const under = !collapsed && this.agents ? agentsBySpace(this.agents, t, rows) : null;\n"),
        ("      return collapsed ? this.compact(r, t, fill) : this.row(r, t, fill, fromIndex, sp);\n",
         "      return collapsed ? this.compact(r, t, fill) : nest(this.row(r, t, fill, fromIndex, sp), under?.get(`space-${r.w.id}`));\n"),
    ],
    "main.js": [
        ('import { SpaceList } from "./spaces.js";\n',
         'import { SpaceList } from "./spaces.js";\nimport { spacesTitle } from "./space-agents.js";\n'),
        ("      this.spaces = new SpaceList(cx, persist);\n",
         "      this.spaces = new SpaceList(cx, persist);\n      this.spaces.agents = new AgentList(cx, persist);\n"),
        ('this.heading(t, narrow ? "" : "Spaces")',
         'this.heading(t, narrow ? "" : spacesTitle(t))'),
    ],
}

mod = pathlib.Path(sys.argv[1])
texts = {name: (mod / name).read_text() for name in EDITS}
for name, edits in EDITS.items():
    for old, new in edits:
        count = texts[name].count(old)
        if count != 1:
            sys.exit(f"{name}: expected one match, found {count}: {old.strip()[:70]}")
        texts[name] = texts[name].replace(old, new)
for name, text in texts.items():
    (mod / name).write_text(text)
