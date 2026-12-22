# herdr-fleet

A [Herdr](https://herdr.dev) app mod that shows every machine you have added to herdr-core at a glance: its CPU per core, memory, and what each of its agents is doing.

Press `⌘⇧F` to open Fleet as a pane on the right of the current tab, and again to close it. **Fleet pane** in the command palette does the same; **Fleet window** opens a wide window with the cards in columns. For a column that stays on the right in every tab and space, see [Always visible](#always-visible). Each machine is a card:

- **Header:** a green dot when hc is connected to it, its name, and its CPU use.
- **Meters:** one bar per CPU (efficiency cores dimmer, red from 90%), and the last 24 readings of total CPU use (4 minutes at the default 10 s).
- **Vitals:** memory use, CPU count, and the 1-minute load average on macOS and Linux.
- **Top programs:** up to three programs using the most CPU, with how many copies run and their share of the machine, such as `python ×7 60%`. macOS and Linux only.
- **Agents:** blocked, failed, working and recently finished agents, each with its status, its `task` and `role` labels, what it last reported, and how long it has been in that state. Agents started outside Herdr, such as runners started with `hc run`, show too.
- **Programs:** shells running something other than their prompt, such as a build or a script.
- **Jobs:** `wait-arriba` waits watching the machine (◷), wherever they run, with how long they have waited and their timeout; and on Linux, jobs started with `systemd-run --user` (▸), with how long they have run.
- **Footer:** idle agents and ones that finished over 12 hours ago, folded into counts. Click to show them.

Above the cards, one line adds up the fleet: `83 of 108 CPUs busy · most free: macmini-m5-pro (13 CPUs)`.

Click an agent that has a tab to go to it, or any other row to peek at its terminal.

While Fleet is open, Herdr's Dock icon shows how many agents are blocked. A notification and a sound come when a machine leaves `connected` (for example to `needs_login`) and when an agent has been blocked for 10 minutes, once each.

The gear in Fleet's header opens its settings, shared by the column, panes and window and kept across restarts:

| Setting | Choices |
|---|---|
| Sort machines | hc order, CPU (last 30 seconds), load per CPU, name |
| Direction | descending or ascending, kept per sort (CPU and load start busiest first); machines with no reading stay last |
| Refresh CPU | every 5, 10 or 30 seconds |
| Resting agents | fold into the card's footer, or show |
| Offline machines | show or hide |
| Alerts | the Dock count, notifications and sounds, on or off |

## Install

On each machine whose CPU you want to see, install [wait-arriba](https://github.com/arriba-tools/wait) 1.2 or later. Then, on the computer running the Herdr app:

```sh
git clone https://github.com/arriba-tools/herdr-fleet
herdr-fleet/scripts/install.sh
```

The script copies `mods/fleet` into `~/.config/herdr-app/mods/`, binds `⌘⇧F` to the pane in `keys.json` unless another command has that key, and runs `herdr-app check`. Run it again after pulling to update a running window. Herdr reloads the mod in place; it doesn't notice edits made through a linked folder, which is why the script copies.

## Always visible

```sh
herdr-fleet/scripts/dock.sh
```

Herdr replaces its own layouts on every start, so the script copies the main layout to `main-fleet`, adds a 400px Fleet column right of the terminals (drag its edge to resize), and switches to it. In that layout `⌘⇧F` shows or hides the column. The copy keeps Herdr's sidebar, tab bar and panels up to date, since it refers to them by name, but not later changes to how the main layout arranges them. To pick those up, switch back to the main layout, move `~/.config/herdr-app/layouts/main-fleet.json` to the Trash, and run the script again.

## Agents under their spaces

```sh
herdr-fleet/scripts/sidebar.sh
```

In the `main-fleet` layout, the sidebar lists each space's agents under it, with their helpers, status and age, and the separate Agents list is hidden. The Spaces heading counts what needs you. Agents keep the list's order for `agent.next` and `agent.select`. In the folded rail, only spaces show.

Under the heading, two menus sort the list, and their choices open in place:

- **Spaces:** Your order, Needs you first, Recent activity, Name, or Busiest (most agents working). A checkout moves with its worktrees, and dragging is off unless it is Your order.
- **Agents:** Listed, Status, Recent or Name, each either way (Needs you first or Idle first, A to Z or Z to A).

The heading's buttons:

- **Collapse all / Expand all** folds every agent's helpers, or opens them all. An agent's own arrow still folds just that one. A folded agent keeps its helpers that need you in view, and its count turns red.
- **Layout and filters** (the gear) opens settings under the heading, like Fleet's:

  | Setting | Choices |
  |---|---|
  | Layout | List: each space with its agents under it. Compact: one line per space with its agents as marks, and only the active space opened. Status: Herdr's Needs you, Working, Done and Idle groups, each agent named by its space, plus Recently idle (open) for agents that stopped within the hour. Tiles: spaces in two columns, then the active space's agents. |
  | Idle agents | Show or Hide (focused and pinned agents always show) |
  | Spaces without agents | Show or Hide (the active space always shows, and so does a checkout whose worktree has an agent) |

- **+** makes a new space, as before.

A mod can only import its own files, so the script copies Herdr's sidebar mod to `sheet-side-fleet` with `mod.clone`, patches it with `sidebar/patch.py` and `sidebar/space-agents.js`, and points the layout's Spaces block at the copy. The copy does not follow Herdr's updates: run the script again after one. It moves the old copy to the Trash, and if Herdr's sidebar changed too much for the patch, it puts the old copy back and says so. `scripts/sidebar.sh --undo` returns to Herdr's sidebar and Agents list. Herdr's sidebar is under the Apache License 2.0; this repo holds only the patch, and the copy is made on your machine.

## What it runs

- `hc machine ls --json` every 30 seconds.
- `wait-arriba print --json` on each connected machine every 10 seconds (or as set), through hc's own connection, while Fleet is open and the Herdr window is visible. Fleet views in several tabs share one set of readings. It runs under `sh -c` with `~/.local/bin` and `~/.cargo/bin` added to PATH, and then reads the load average (`/proc/loadavg` or `sysctl -n vm.loadavg`), `ps` for the top programs and running waits, and on Linux `systemctl --user` for running `systemd-run` units. Where `sh` fails, it runs `wait-arriba` directly and shows CPU and memory only.
- `hostname -s` once, to name this computer's card.

Agent status and messages come from Herdr itself, live, with no polling. It writes nothing and makes no network requests of its own.

To tag a runner with a task or role, use `hc label <terminal> task=... role=...`.

## Development

```sh
node --test mods/fleet/*.test.mjs sidebar/*.test.mjs
```

tests the grouping and sampling helpers in `model.js`.
