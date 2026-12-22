# Fleet

A window with one card per herdr-core machine. Each card shows the machine's CPU per core and memory, then what its agents are doing, so a glance says which machines are busy and which agents need you.

**What you see:** a window 1120px wide and 85% of the window's height, `popover` background. A 44px header: `Fleet` (14px, semibold), then a `dim` summary (`9 machines · 12 working · 4 blocked · 2 error · 21 done`), then `CPU every 10 s` and a 26px `×`. Below it, cards in columns 340px wide or more (three at 1120px), each card placed in the shortest column. A card is `background` with a 1px `border`, 8px radius, 10px padding:

- **Header row:** an 8px dot (`ansi2` when hc's state is `connected`, `blocked` otherwise, with the state written after the name), the machine's name (this computer: `hostname -s`), semibold, and at the right its total CPU percent, 13px semibold, `blocked` from 90%.
- **Meters, 24px high:** at the left one 5px bar per CPU on a `raised` track, `accent`, `blocked` from 90%, efficiency cores at 55% opacity; at the right the last 48 totals as 2px bars with 1px gaps on a `raised` track 144px wide, `muted`, `blocked` from 90%.
- **Vitals line,** 11px `dim`: `mem 55% · 12 CPUs`, with `· 40 s ago` added once the reading is over 20 s old; `measuring…` before the first; `CPU: <reason>` in `blocked` when it never read.
- **Agent rows,** 20px: a 12px status mark (working: a braille spinner in `working`; blocked `●` and error `✕` in `blocked`; done `✓` in `done`; idle `○` in `idle`), the name (at most 150px, truncated), its `task` and `role` labels as a 10.5px `muted` chip on `raised` (at most 90px), the agent's last message in `dim` (truncated), and the time in that state (`now`, `12m`, `3h`, `2d`). Tooltip: address · folder · program · message.
- **Program rows:** `›` then the command line in `muted`, and its folder at the right.
- **Footer,** 11px `dim`: `4 idle · 12 done earlier · 33 shells`; clicking it shows the folded agents and reads `hide resting`.

**How it behaves:** agents sort blocked, error, working, done, idle, and newest change first within each. Idle agents and ones done over 12 hours ago fold into the footer. Clicking a row runs `agent.focus` for an agent that has a pane, else `terminal.peek`, and closes the window. Esc and `×` close it. Statuses and messages update live; CPU every 10 s while `window().visible` is not false; machines every 30 s.

**Built from:** one mod, `mods/fleet`, opened as a window overlay (`mod.json`: `kind: "window"`, `key: "fleet"`) by `mod.open:fleet` on `cmd-shift-f` and a palette entry. It reads `terminals()` (every live core terminal: `address` with a `machine/` prefix for other machines, `status`, `report.msg`, `status_ms`, `program.agent`, `program.shell`, `foreground`, `name`, `title`, `labels`), `agents()` (to know which have panes), `theme()` and `window()`, and runs `hc machine ls --json` (skipping `temporary` machines) and, per connected machine, `exec("wait-arriba", ["print", "--json"], { on })`. `model.js` holds the grouping, sorting, folding and sample parsing with no Herdr imports; `cpu.js` the sampler and its history.

**Watch out:** Herdr doesn't reload a mod whose folder is a symlink, so install by copying. `hc exec` gets a short PATH; a machine with `wait-arriba` in `~/.local/bin` needs the `sh -c` retry with that folder added. A runner started with `hc run` has no pane, so `agent.focus` does nothing for it; peek instead. `window().visible` is false while the display sleeps, so CPU readings stop until it is seen again.

**Done when:** every machine in `hc machine ls` but the temporary ones has a card; CPU and memory appear within a few seconds of opening; the history grows by one bar every 10 s while the window is visible; a blocked runner on another machine shows `●` with its message; clicking it opens a peek; `node --test mods/fleet/*.test.mjs` passes; `herdr-app check mods/fleet` passes.
