"""Patch a copy of Herdr's sheet-side mod to list agents by status in place of its spaces."""
import pathlib
import sys

EDITS = {
    "agents.js": [
        ('import { agents, terminals, panes, focused, spaces, hc, run, shared, setAgentOrder, window, layoutOptions } from "herdr";\n',
         'import { agents, terminals, panes, focused, spaces, hc, run, shared, setAgentOrder, window, layoutOptions } from "herdr";\n'
         'import { allTerminals, dimIdle, machineIcon, needsBadge, spaceMenu } from "./status.js";\n'
         'import { pullIcon } from "./pulls.js";\n'
         'import { hush, place, rest, wrote } from "./files.js";\n'),
        ("    const all = terminals();\n",
         "    const all = allTerminals();\n"),
        ('      .on_click(() => run("pane.focus", { pane: a.pane }))\n      .when(Boolean(pic)',
         '      .on_click(() => { hush(); run("pane.focus", { pane: a.pane }); })\n'
         '      .on_mouse_down("right", () => { hush(); spaceMenu(a.space); })\n      .on_mouse_move(place)\n      .when(Boolean(pic)'),
        ('      .tooltip([a.space_name, detail, machine].filter(Boolean).join(" · "))\n',
         '      .when(!wrote(a.address), el => el.tooltip([a.space_name, detail, machine].filter(Boolean).join(" · ")))\n'),
        ("        else if (this.hovered === a.address) this.hovered = null;\n        cx.notify();\n",
         "        else if (this.hovered === a.address) this.hovered = null;\n"
         "        rest(cx, over, { address: a.address, name: detail ?? label, space: a.space });\n        cx.notify();\n"),
        ('      .on_click(() => run(listed.has(k.address) ? "pane.focus" : "terminal.peek", { terminal: k.address }))\n',
         '      .on_click(() => { hush(); run(listed.has(k.address) ? "pane.focus" : "terminal.peek", { terminal: k.address }); })\n'
         "      .on_mouse_move(place)\n"
         "      .on_hover((over, cx) => rest(cx, over, { address: k.address, name: k.name || k.template || k.program?.name || k.address }))\n"),
        ("  rows(t, rail) {\n",
         "  rows(t, rail, under = null) {\n"),
        ("    const byPriority = !groupedBySpace();\n",
         "    const byPriority = Boolean(under) || !groupedBySpace();\n"
         "    if (under) under.arrange(top, this.changed, () => labelsFor(top.map(item => item.agent)));\n"),
        ("    if (byPriority) top.sort(",
         "    if (byPriority && !under) top.sort("),
        ('        const forced = kids.some(k => k.status === "blocked");\n',
         '        const forced = !under && kids.some(k => k.status === "blocked");\n'),
        ('        const folded = (choices[a.address] ?? layoutOptions().helpers === "folded") && !forced;\n',
         '        const folded = (choices[a.address] ?? (under ? under.folded : layoutOptions().helpers === "folded")) && !forced;\n'),
        ("          ...(folded ? [] : kids.map(k => this.subRow(t, a.address, k, shown, listed, byPriority)))];\n",
         "          ...(folded ? (under ? under.needing(a.address, kids) : []) : kids).map(k => this.subRow(t, a.address, k, shown, listed, byPriority))];\n"),
        ('.text_size(11.5).text_color(folded ? t[helperStatus] ?? t.dim : t.dim)\n',
         '.text_size(11.5).text_color(folded && helperStatus !== "blocked" ? t[helperStatus] ?? t.dim : t.dim)\n'),
        ('const sections = { blocked: "Needs you", done: "Done", working: "Working", idle: "Idle" };\n',
         'const sections = { blocked: "Needs you", done: "Done", working: "Working", recent: "Recently idle", idle: "Idle" };\n'),
        ("div().id(`agent-icon-${a.address}`).flex_none().child(pic)\n",
         "div().id(`agent-icon-${a.address}`).flex_none().opacity(dimIdle(a.status, a.focused)).child(pic)\n"),
        ("      .when(Boolean(machine), el => el.child(div().text_size(10).text_color(t.dim).child(machine)))\n",
         "      .children(machineIcon(t, a.address))\n"
         "      .children(pullIcon(t, a.address))\n"
         "      .children(needsBadge(t, a.address, members, folded))\n"),
        ("      .child(mark(t, status, byPriority));\n",
         "      .children(machineIcon(t, k.address).map(el => el.mx(7)))\n      .child(mark(t, status, byPriority));\n"),
        ("div().mr(8).child(pic)",
         "div().mr(8).opacity(dimIdle(status, k.address === shown)).child(pic)"),
        ("h_flex().flex_1().min_w(0).justify_end().child(appIcon(",
         "h_flex().flex_1().min_w(0).justify_end().opacity(dimIdle(a.status, a.focused)).child(appIcon("),
        ("    const duration = age(now - this.changed[a.address].at);\n",
         "    const duration = age(now - (a.since ?? this.changed[a.address].at));\n"),
    ],
    "spaces.js": [
        ('import { v_flex, h_flex } from "gpui-base";\n',
         'import { v_flex, h_flex } from "gpui-base";\nimport { statusList, view } from "./status.js";\n'),
        ("    const rows = this.ordered(sp, ms);\n",
         "    if (!collapsed && this.agents) { this.activeAt = -1; return statusList(this.agents, t, view()); }\n"
         "    const rows = this.ordered(sp, ms);\n"),
    ],
    "main.js": [
        ('import { SpaceList } from "./spaces.js";\n',
         'import { SpaceList } from "./spaces.js";\n'
         'import { agentsTitle, anyOpen, foldAll, foldIcon, newFrame, sortBar } from "./status.js";\n'
         'import { PullMenu, followPulls } from "./pulls.js";\n'
         'import { doLater } from "./later.js";\n'
         'import { FilesMenu } from "./filesmenu.js";\n'),
        ("this.menu = new SidebarMenu(options, cx);",
         'this.menu = options.menu === "pulls" ? new PullMenu(options) : options.menu === "files" ? new FilesMenu(options, cx) : new SidebarMenu(options, cx);'),
        ("  render() {\n    const t = theme();\n",
         "  render() {\n    newFrame();\n    const t = theme();\n"),
        ("      this.spaces = new SpaceList(cx, persist);\n",
         "      this.spaces = new SpaceList(cx, persist);\n      this.spaces.agents = new AgentList(cx, persist);\n"
         "      if (persist) { followPulls(cx); doLater(cx); }\n"),
        ('this.heading(t, narrow ? "" : "Spaces")',
         'this.heading(t, narrow ? "" : agentsTitle(t))'),
        ('        .child(this.button(t, "sheet-new-space", "plus", "New space", () => run("space.new"))))\n',
         "        .child(h_flex().gap(2).items_center()\n"
         "          .when(!narrow, el => el.child(this.foldButton(t)))\n"
         '          .child(this.button(t, "sheet-new-space", "plus", "New space", () => run("space.new")))))\n'
         "      .when(!narrow, el => el.child(sortBar(this, t)))\n"),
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
