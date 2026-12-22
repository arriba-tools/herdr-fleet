# herdr-fleet

A [Herdr](https://herdr.dev) app mod that shows every machine you have added to herdr-core at a glance: its CPU per core, memory, and what each of its agents is doing.

Press `⌘⇧F` to open Fleet as a pane on the right of the current tab, and again to close it. **Fleet pane** in the command palette does the same; **Fleet window** opens a wide window with the cards in columns. For a column that stays on the right in every tab and space, see [Always visible](#always-visible). Each machine is a card:

- **Header:** a green dot when hc is connected to it, its name, and its CPU use.
- **Meters:** one bar per CPU (efficiency cores dimmer, red from 90%), and the last 24 readings of total CPU use (4 minutes at the default 10 s).
- **Vitals:** memory use, CPU count, and the 1-minute load average on macOS and Linux.
- **Agents:** blocked, failed, working and recently finished agents, each with its status, its `task` and `role` labels, what it last reported, and how long it has been in that state. Agents started outside Herdr, such as runners started with `hc run`, show too.
- **Programs:** shells running something other than their prompt, such as a build or a script.
- **Footer:** idle agents and ones that finished over 12 hours ago, folded into counts. Click to show them.

Click an agent that has a tab to go to it, or any other row to peek at its terminal.

The gear in Fleet's header opens its settings, shared by the column, panes and window and kept across restarts:

| Setting | Choices |
|---|---|
| Sort machines | hc order, CPU (last 30 seconds), load per CPU, name |
| Direction | descending or ascending, kept per sort (CPU and load start busiest first); machines with no reading stay last |
| Refresh CPU | every 5, 10 or 30 seconds |
| Resting agents | fold into the card's footer, or show |
| Offline machines | show or hide |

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

## What it runs

- `hc machine ls --json` every 30 seconds.
- `wait-arriba print --json` on each connected machine every 10 seconds (or as set), through hc's own connection, while Fleet is open and the Herdr window is visible. Fleet views in several tabs share one set of readings. It runs under `sh -c` with `~/.local/bin` and `~/.cargo/bin` added to PATH, followed by `/proc/loadavg` or `sysctl -n vm.loadavg` for the load average; where `sh` fails, it runs `wait-arriba` directly, without load.
- `hostname -s` once, to name this computer's card.

Agent status and messages come from Herdr itself, live, with no polling. It writes nothing and makes no network requests of its own.

To tag a runner with a task or role, use `hc label <terminal> task=... role=...`.

## Development

```sh
node --test mods/fleet/*.test.mjs
```

tests the grouping and sampling helpers in `model.js`.
