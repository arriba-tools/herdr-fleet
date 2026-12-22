"""Patch a copy of Herdr's sheet-side mod to list each space's agents under it."""
import pathlib
import sys

EDITS = {
    "agents.js": [
        ("  rows(t, rail) {\n",
         "  rows(t, rail, under = null) {\n    this.nesting = Boolean(under?.out);\n"),
        ("    const byPriority = !groupedBySpace();\n",
         "    const byPriority = under ? !under.out : !groupedBySpace();\n"
         "    if (under) under.arrange(top, this.changed, () => labelsFor(top.map(item => item.agent)));\n"),
        ("    if (byPriority) top.sort(",
         "    if (byPriority && !under) top.sort("),
        ("    const pinned = top.filter(item => item.agent.pinned);\n    const rest = top.filter(item => !item.agent.pinned);\n",
         "    const pinned = under ? [] : top.filter(item => item.agent.pinned);\n    const rest = under ? top : top.filter(item => !item.agent.pinned);\n"),
        ("      return [header, ...(open ? members.flatMap(({ agent: a }) => {\n",
         "      const body = open || under?.out ? members.flatMap(({ agent: a }) => {\n"),
        ('        const forced = kids.some(k => k.status === "blocked");\n',
         '        const forced = !under && kids.some(k => k.status === "blocked");\n'),
        ('        const folded = (choices[a.address] ?? layoutOptions().helpers === "folded") && !forced;\n',
         '        const folded = (choices[a.address] ?? (under ? under.folded : layoutOptions().helpers === "folded")) && !forced;\n'),
        ("          ...(folded ? [] : kids.map(k => this.subRow(t, a.address, k, shown, listed, byPriority)))];\n",
         "          ...(folded ? (under ? under.needing(kids) : []) : kids).map(k => this.subRow(t, a.address, k, shown, listed, byPriority))];\n"),
        ("      }) : [])];\n    });\n",
         "      }) : [];\n      if (under?.out) { under.out.set(id, body); return []; }\n      return [header, ...body];\n    });\n"),
        ('const sections = { blocked: "Needs you", done: "Done", working: "Working", idle: "Idle" };\n',
         'const sections = { blocked: "Needs you", done: "Done", working: "Working", recent: "Recently idle", idle: "Idle" };\n'),
        ("    const duration = age(now - this.changed[a.address].at);\n",
         "    const duration = age(now - (a.since ?? this.changed[a.address].at));\n"),
        ("    const full = byPriority || a.pinned;\n",
         "    const full = byPriority || (a.pinned && !this.nesting);\n"),
    ],
    "spaces.js": [
        ('import { v_flex, h_flex } from "gpui-base";\n',
         'import { v_flex, h_flex } from "gpui-base";\n'
         'import { agentsBySpace, bodyFor, nest, spaceRows, spaceTail, statusList, tiles, view } from "./space-agents.js";\n'),
        ("    const rows = this.ordered(sp, ms);\n",
         "    const v = view();\n"
         "    const shown = spaceRows(this.ordered(sp, ms), v, this.agents);\n"
         "    const rows = shown.rows;\n"
         "    this.hiddenOn = shown.hiddenOn;\n"
         "    this.stats = shown.stats;\n"
         "    this.view = v;\n"
         '    this.sorted = v.spaces !== "yours";\n'
         '    if (!collapsed && this.agents && v.layout === "status") { this.activeAt = -1; return statusList(this.agents, t, v); }\n'
         "    const under = !collapsed && this.agents ? agentsBySpace(this.agents, t, rows, v) : null;\n"
         '    if (!collapsed && v.layout === "tiles") { this.activeAt = -1; return tiles(this, t, rows, w => markFill(t, colors[w.id]), under); }\n'),
        ("      return collapsed ? this.compact(r, t, fill) : this.row(r, t, fill, fromIndex, sp);\n",
         "      return collapsed ? this.compact(r, t, fill) : nest(this.row(r, t, fill, fromIndex, sp), bodyFor(v, r.w, under));\n"),
        ("[loading(m) ? loadingRow(m) : cell(empty)]",
         "(this.hiddenOn.has(m) && !loading(m) ? [] : [loading(m) ? loadingRow(m) : cell(empty)])"),
        ("        if (this.pressed === null) return;\n",
         "        if (this.pressed === null || this.sorted) return;\n"),
        ("          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),\n",
         "          .child(spaceTail(this, w, t) ?? (g ? this.gitTail(g, tree, w.name, t) : div().flex_1())),\n"),
    ],
    "main.js": [
        ('import { SpaceList } from "./spaces.js";\n',
         'import { SpaceList } from "./spaces.js";\n'
         'import { anyOpen, foldAll, foldIcon, sortBar, spacesTitle, viewPanel } from "./space-agents.js";\n'),
        ("      this.spaces = new SpaceList(cx, persist);\n",
         "      this.spaces = new SpaceList(cx, persist);\n      this.spaces.agents = new AgentList(cx, persist);\n"),
        ('this.heading(t, narrow ? "" : "Spaces")',
         'this.heading(t, narrow ? "" : spacesTitle(t))'),
        ('        .child(this.button(t, "sheet-new-space", "plus", "New space", () => run("space.new"))))\n',
         "        .child(h_flex().gap(2).items_center()\n"
         "          .when(!narrow, el => el.child(this.foldButton(t)).child(this.button(t, \"sheet-space-view\", \"settings\", \"Layout and filters\",\n"
         "            (_e, cx) => { this.tune = !this.tune; cx.notify(); }).when(Boolean(this.tune), b => b.bg(t.selected).text_color(t.foreground))))\n"
         '          .child(this.button(t, "sheet-new-space", "plus", "New space", () => run("space.new")))))\n'
         "      .when(!narrow, el => el.child(sortBar(this, t)))\n"
         "      .when(Boolean(this.tune) && !narrow, el => el.child(viewPanel(t)))\n"),
        ("  revealSpace() {\n",
         "  foldButton(t) {\n"
         "    const open = anyOpen();\n"
         "    return h_flex().id(\"sheet-fold-all\").size(26).flex_none().items_center().justify_center().rounded(7)\n"
         "      .text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()\n"
         "      .tooltip(open ? \"Collapse all helpers\" : \"Expand all helpers\")\n"
         "      .on_mouse_down(\"left\", (_e, cx) => cx.stop_propagation())\n"
         "      .on_click((_e, cx) => { foldAll(open); cx.notify(); }).child(foldIcon(open));\n"
         "  }\n\n  revealSpace() {\n"),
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
