# herdr-fleet

A [Herdr](https://herdr.dev) app mod that shows every machine you have added to herdr-core at a glance: its CPU per core, memory, and what each of its agents is doing.

Press `⌘⇧F`, or pick **Fleet** in the command palette, to open the window. Each machine is a card:

- **Header:** a green dot when hc is connected to it, its name, and its CPU use.
- **Meters:** one bar per CPU (efficiency cores dimmer, red from 90%), and the last 8 minutes of total CPU use.
- **Agents:** blocked, failed, working and recently finished agents, each with its status, its `task` and `role` labels, what it last reported, and how long it has been in that state. Agents started outside Herdr, such as runners started with `hc run`, show too.
- **Programs:** shells running something other than their prompt, such as a build or a script.
- **Footer:** idle agents and ones that finished over 12 hours ago, folded into counts. Click to show them.

Click an agent that has a tab to go to it, or any other row to peek at its terminal.

## Install

On each machine whose CPU you want to see, install [wait-arriba](https://github.com/arriba-tools/wait) 1.2 or later. Then, on the computer running the Herdr app:

```sh
git clone https://github.com/arriba-tools/herdr-fleet
herdr-fleet/scripts/install.sh
```

The script copies `mods/fleet` into `~/.config/herdr-app/mods/`, binds `⌘⇧F` in `keys.json` unless that key is taken, and runs `herdr-app check`. Run it again after pulling to update a running window. Herdr reloads the mod in place; it doesn't notice edits made through a linked folder, which is why the script copies.

## What it runs

- `hc machine ls --json` every 30 seconds.
- `wait-arriba print --json` on each connected machine every 10 seconds, through hc's own connection, while the window is open and visible. If `wait-arriba` isn't on that machine's PATH, it tries again with `~/.local/bin` and `~/.cargo/bin` added.
- `hostname -s` once, to name this computer's card.

Agent status and messages come from Herdr itself, live, with no polling. It writes nothing and makes no network requests of its own.

To tag a runner with a task or role, use `hc label <terminal> task=... role=...`.

## Development

```sh
node --test mods/fleet/*.test.mjs
```

tests the grouping and sampling helpers in `model.js`.
