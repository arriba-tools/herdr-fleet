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

## Sprites

At the bottom of Fleet, every Fly sprite in your selected organization, grouped by project (the name before `-sprite<n>`), projects with a running sprite first. Each sprite shows its number, a filled dot and how long it has been running, or a hollow dot when cold; sprite 1, 2, ... line up across projects. Hover one for its full name and when it started. It comes from Fly's list, so it says whether a sprite is running, not how busy it is.

## GitHub bar

```sh
herdr-fleet/scripts/github.sh
```

Along the bottom of the `main-fleet` work area, level with the sidebar's footer, your unread GitHub notifications in a row, newest first. Every 5 seconds the row steps along by one, and it holds still while the pointer is over it; the arrows at the right step it by hand. Each shows its kind (pull request, issue, release, CI, discussion), repository, title, why you got it and how long ago. Review requests, mentions, assignments and security alerts are red. Click one, or its open button, to open it in the browser; its × dismisses it without opening. Either way it is marked read on GitHub and leaves the bar, which shows unread notifications only. Marking read needs `gh` to hold the `notifications` scope: if it does not, the notification comes back and the bar says so, and `gh auth refresh -h github.com -s notifications` adds it. Releases and CI open their repository's page. The GitHub mark and count open the notifications page. `scripts/github.sh --undo` takes the bar out.

## Agents by status in the sidebar

```sh
herdr-fleet/scripts/sidebar.sh
```

In the `main-fleet` layout, the sidebar's Spaces list gives way to every agent grouped by status: Needs you, Working, Done, Recently idle (stopped within 4 hours) and Idle, folded. Each agent is named by its space, with its helpers, status and age. Right-click an agent for its space's menu: Rename, worktrees, Color and Close. The separate Agents list is hidden. The heading counts what needs you, helpers included. In the folded rail, spaces show as before.

- **Sort** under the heading: Listed, Status, Recent or Name, each either way (such as Needs you first or Idle first), and Show idle agents (focused and pinned agents always show). The order holds within each group, and `agent.next` and `agent.select` follow it.
- **Collapse all / Expand all** folds every agent's helpers, or opens them all. An agent's own arrow still folds just that one. A folded agent keeps its helpers that need you in view, and its count turns red.
- **+** makes a new space, as before.

A mod can only import its own files, so the script copies Herdr's sidebar mod to `sheet-side-fleet` with `mod.clone`, patches it with `sidebar/patch.py` and `sidebar/status.js`, and points the layout's Spaces block at the copy. The copy does not follow Herdr's updates: run the script again after one. It moves the old copy to the Trash, and if Herdr's sidebar changed too much for the patch, it puts the old copy back and says so. `scripts/sidebar.sh --undo` returns to Herdr's sidebar and Agents list. Herdr's sidebar is under the Apache License 2.0; this repo holds only the patch, and the copy is made on your machine.

### Usage

The script also puts a Usage section at the bottom of that list:

- **Each account's limits**: its 7-day and 5-hour windows side by side, each with the share used, the time left until it resets, and a bar that turns amber at 70% and red at 90%. Hover a window for the reset's clock time, or the account for its extra usage, weekly Fable share and how old the reading is. A window whose reset has passed shows a dash until a session on that account reads it again; a window the account does not report is left out, and the other fills the row.
- **Tokens**: today and the last 7 days across every machine, with a small bar per day between them, today's on the right. Hover a bar for its day, or today's count for the share read from cache and the output tokens. The tooltip gives the share read from cache.

Claude Code hands each session's limits to the status line command. `~/.claude/statusline.sh` saves them to `/tmp/statusline-limits-<account>`, named by `CLAUDE_ALIAS`, each time it draws. The default login's limits come from Anthropic's usage endpoint instead, which it reads every 5 minutes. Each account shows the freshest reading from any machine, so it is only as current as the last session that ran on that account. Tokens come from Claude Code's transcripts, `~/.claude/projects/**/*.jsonl`; other agents, such as Codex, are not counted.

## What it runs

- `hc machine ls --json` every 30 seconds.
- `wait-arriba print --json` on each connected machine every 10 seconds (or as set), through hc's own connection, while Fleet is open and the Herdr window is visible. Fleet views in several tabs share one set of readings. It runs under `sh -c` with `~/.local/bin` and `~/.cargo/bin` added to PATH, and then reads the load average (`/proc/loadavg` or `sysctl -n vm.loadavg`), `ps` for the top programs and running waits, and on Linux `systemctl --user` for running `systemd-run` units. Where `sh` fails, it runs `wait-arriba` directly and shows CPU and memory only.
- `hostname -s` once, to name this computer's card.
- For the GitHub bar, `gh api notifications` every minute, with the login `gh` already has.
- `fly sprites list --json` every 15 minutes, with `~/.fly/bin` added to PATH. It asks Fly's API, not the sprites, so a cold sprite stays cold.
- For the Usage section, a Python script on each connected machine every 5 minutes, under `python3` or else `python`. It adds up the tokens in the transcripts of the last 8 days, reading only what each file gained since its last run, and stops after 40 seconds, carrying on next time. It keeps its place in `~/.cache/herdr-fleet/usage-v1.json`, the only file Fleet writes.

Agent status and messages come from Herdr itself, live, with no polling. Fleet makes no network requests of its own.

To tag a runner with a task or role, use `hc label <terminal> task=... role=...`.

## Development

```sh
node --test mods/fleet/*.test.mjs sidebar/*.test.mjs
```

tests the grouping and sampling helpers in `model.js`.
