# herdr-fleet

[Herdr](https://herdr.dev) app mods for a fleet of machines and their agents: a Fleet pane with each herdr-core machine's CPU, memory and agents and your EC2 instances, a sidebar of agents by status with Claude usage, and a bar of waiting agents and GitHub and Jira notifications.

![Agents by status and Claude usage in the sidebar, machine cards and sprites in Fleet, notifications under the terminals](docs/screenshot.png)

## Install

Install [wait-arriba](https://github.com/arriba-tools/wait) 1.2 or later on each machine whose CPU you want to see, 1.4 for its GPU too, 1.8 for a laptop's battery, 1.9 for the watts that it measures, or 1.10 for those of a Windows machine's processor. Then, on the computer running Herdr:

```sh
git clone https://github.com/arriba-tools/herdr-fleet
herdr-fleet/scripts/install.sh
```

Run it again after pulling. The other scripts below are optional.

## Commands

| Command | Does |
|---------|------|
| [`scripts/install.sh`](#fleet) | Installs or updates Fleet, and binds `⌘⇧F` to a Fleet pane |
| [`scripts/dock.sh [LAYOUT]`](#always-visible) | Copies the main layout to `LAYOUT`, `main-fleet` by default, with a Fleet column |
| [`scripts/sidebar.sh [--undo] [LAYOUT]`](#agents-by-status) | Lists agents by status, with usage, in that layout's sidebar |
| [`scripts/github.sh [--undo] [LAYOUT]`](#notifications-bar) | Adds the notifications bar to that layout, in place of Herdr's popups for agents |

| In Herdr | Does |
|----------|------|
| `⌘⇧F` | Opens or closes a Fleet pane, or in `main-fleet` shows or hides the column |
| **Fleet pane** in the palette | Opens Fleet as a pane on the right |
| **Fleet window** in the palette | Opens Fleet as a window, with the cards in columns |
| Rest the pointer on an agent in the sidebar | Lists its latest output, links and folders |
| Right-click an agent in the sidebar | Opens its space's menu: Rename, worktrees, Color and Close |

## Fleet

Each machine is a slim card of two lines: its name, a bolt that is lit while its processor's [turbo boost](#turbo-boost) is on, a dot for each agent, and its CPU use after a bar for each of its last minutes, with its GPU use hanging below; then its power, GPU, memory and disk. A laptop that runs on its battery shows that too. Point at the name for the rest, or click it for the full card, which the **Cards** setting makes the usual one:

- **Header:** a green dot when hc is connected, the name, and its power.
- **Gauges:** CPU, GPU and memory, each number over a bar for each of its last minutes, and how full the home folder's disk is, all red from 90%. A GPU's number is its average over the last 2 minutes, since a render that works in bursts reads 0% between them. With several GPUs, the busiest. Point at the CPU one for how many CPUs are at 90% or more. The bars start over when Herdr does.
- **Vitals:** CPU count, and 1-minute load on macOS and Linux. A laptop's battery is at the right, green while charging and red from 20% when not plugged in. The whole card then pulses for a few seconds and stays tinted until it is plugged in.
- **Power:** its draw in watts, and what a month of its electricity costs at its average draw, once Fleet has a [price](#power-cost). The header adds them up.
- **Top programs:** up to three, such as `python ×7 60%` (macOS and Linux).
- **Agents:** a dot each, red for one that needs you or failed and yellow for one that works. Point at a dot for the agent's name, `task` and `role` labels, last message, time in that state and the `wait-arriba` waits it is in. Click it to go to the agent's tab. Runners started with `hc run` count too.
- **Programs:** shells running something other than their prompt.
- **Jobs:** on Linux, `systemd-run --user` units (▸), and anywhere, waits without an agent that will run a command (◷).

Above the cards: the CPU use of all machines together, now and with a bar for each of the last minutes, where a machine counts by its number of CPUs. Under it, `83 of 108 CPUs busy · most free: macmini-m5-pro (13 CPUs)`, and **show 44 idle** to add a hollow dot for each agent that is idle or done, and each machine's count of idle shells. Click a program's row to peek at its terminal.

The Dock icon counts blocked agents. A notification and sound come when a machine leaves `connected` and when an agent has been blocked for 10 minutes.

The gear opens settings, shared by every copy:

| Setting | Choices |
|---|---|
| Sort machines | hc order, CPU, load per CPU or name, either direction |
| Cards | slim, or full |
| Refresh CPU | every 5, 10 or 30 s |
| Idle agents | show or hide those that are idle or done, hidden by default |
| Offline machines | show or hide |
| Stopped EC2 | show or hide stopped instances |
| EC2 cost | show or hide what EC2 cost this month, hidden by default |
| Electricity | a ZIP code or your own price, for the [cost of power](#power-cost) |
| Alerts | on or off |

### Power cost

In `~/.config/herdr-app/fleet-power.json`:

```json
{ "rate": 0.36, "plan": "tier 2, with tax", "machines": { "build-box": [14, 100] } }
```

Set the price in Fleet's settings: a ZIP code fills in the average that its utility charged homes in 2024, from [OpenEI's table](https://data.openei.org/submissions/8563), which Fleet downloads and searches here. Type over it with the price on your bill, which is often higher for what you use last. The file has it as `rate`, in dollars. A Mac measures its own draw, as does another laptop while on battery. Any other machine needs its watts when idle and when every CPU is busy, and Fleet estimates its draw in between, plus what an NVIDIA card reports. Windows measures most processors' own draw, so there Fleet adds 70% of the idle watts to that, for the rest of the machine, and 10% for the power supply. A third figure is its watts when busy with turbo boost off. A plug-in power meter gives the best numbers; `here` names the computer running Herdr. The month assumes the average of the last 30 days that Fleet watched, with a machine that was off or away using nothing.

### Turbo boost

Windows machines and Intel ones on Linux have a bolt by their name, dim while turbo boost is off. Click it on a Windows machine to switch turbo boost, which keeps its programs running. It changes the boost mode of the power plan in use, plugged in and on battery, and turning it on again restores the modes it had. Linux leaves the setting to an administrator.

### EC2

At the bottom of Fleet, the EC2 instances of every AWS CLI profile, each in its profile's configured region: name, type, about what a running one has cost since its launch, and the time since then or since it stopped. The cost takes AWS's hourly price, or the current one for spot, and leaves out disks, addresses and traffic. A filled dot is running, an amber one starting or stopping, a hollow one stopped. **hide 3 stopped** beside the heading hides the stopped ones. Click **EC2** to open the AWS console.

With more than one profile, click its name beside the heading to leave it out or bring it back. One left out isn't read.

A profile that can't be read says why, with the `aws login` command when it is signed out, and keeps its last list. Click it to read again.

**show cost** adds what EC2 cost this month and last over the picked profiles, in every region and before credits, then this month's compute and storage. It comes from Cost Explorer, which charges $0.01 a request. Fleet asks at most once per AWS account every 6 hours, only while the cost is shown, and keeps the last reading across restarts.

### Always visible

`dock.sh` copies Herdr's main layout to `main-fleet` with a 400px Fleet column, and switches to it. Herdr rewrites its own layouts on every start, hence the copy. To pick up later changes to the main layout, switch back to it, move `~/.config/herdr-app/layouts/main-fleet.json` to the Trash and run the script again.

## Agents by status

`sidebar.sh` replaces the `main-fleet` sidebar's spaces with every agent grouped by status: Needs you, Working, Done, Recently idle (within 4 hours) and Idle. Each agent shows its space, helpers, status and age, and an idle one's icon is dimmed.

- **Sort:** Listed, Status, Recent or Name, either way, and whether to show idle agents. Status lists each status newest first. `agent.next` follows the order.
- **Collapse all** folds every agent's helpers. Those that need you become a badge such as `! 6` in the agent's row, which lists them on a click.
- **Right-click** an agent for its space's menu: Rename, worktrees, Color and Close.
- **Machine:** an agent or helper running on another machine shows a server icon; hover it for the machine's name.

### What an agent wrote

Rest the pointer on an agent or helper for a second to list what it made in the last 7 days, newest first:

- **Output:** images, PDFs, web pages, video and audio, with previews. Scroll for more, up to 30. The newest video is always among the first six.
- **Links:** the pages it named in its messages, such as pull requests, releases and gists. A pull request or issue shows its title, and its icon is green when open or CI passed, red when CI fails or changes are requested, yellow while CI runs, purple when merged and gray when closed.
- **Folders:** the ones it wrote to. Point at one for its full path.

**Open folder** opens the agent's own folder.

| Click | On this Mac | On another machine |
|-------|-------------|--------------------|
| Output | Opens it in its default app, or an SVG in the browser | Opens a read-only copy, up to 30 MB |
| A link | Opens it in the browser | The same |
| A folder | Opens it in Finder | Opens a terminal there |
| The copy icon | Copies the file itself, to paste into Finder or a message, or a link's address | The same |
| The folder icon | Shows the file in Finder | |

Click an agent and its list stays shut until the pointer comes back. An agent that made nothing has no list.

`sidebar/wrote.py` reads Claude Code's transcripts, so other agents have no list. A file counts when an edit tool wrote it, or when it last changed while one of the agent's commands ran and the command names it or it is in the agent's scratchpad, its own folder or one of the three others its commands go to most. Videos and audio from a command left running count too, and so do those that a command named before they were made. A command that changed more than 20 files there, such as a build or a checkout, counts only for the files it names and for up to 20 videos and audio files.

It reads each transcript from the end, as far back as 256 MB or about a second allows.

Previews and copies go to a temporary folder. `~/.config/herdr-app/fleet-previews` links to it, because Herdr shows only pictures under its own folder.

### The patch

A mod can import only its own files, so the script clones Herdr's sidebar to `sheet-side-fleet` and patches the copy with `sidebar/patch.py`. Run it again after a Herdr update. If the patch no longer fits, it keeps the old copy and says so. Herdr's sidebar is under the Apache License 2.0; this repo holds only the patch.

### Usage

Below the agents, each Claude account's 7-day and 5-hour limits, with time to reset and a bar that turns amber at 70% and red at 90%. Then tokens today and over 7 days across every machine, with a bar per day. Limits come from `~/.claude/statusline.sh`, which saves each session's to `/tmp/statusline-limits-<account>`, named by `CLAUDE_ALIAS`. An idle session keeps saving its last request's limits, so each account shows the highest reading of its latest window from any machine.

Codex has a row too on a computer where it has run, with the limits of your ChatGPT plan as its newest session on any machine recorded them. Use of Codex elsewhere shows once a session here reports it.

A prepaid [OpenRouter](https://openrouter.ai) account shows the money left, what this month took and how much of its credit is used up. Name each in `~/.config/herdr-app/fleet-credits.json` with a shell command that prints its key, then run `sidebar.sh` again to make room for it, as after installing Codex:

```json
{ "openrouter": "security find-generic-password -s openrouter -w" }
```

## Notifications bar

`github.sh` adds a bar under the terminals of `main-fleet` with a button for agents, one for your unread GitHub notifications, one for recent Jira changes and one for unread Mattermost messages. Each shows how many are in each group, then the newest that matters most. Rest the pointer on one for its list, which closes when the pointer leaves.

When something new arrives, its button pulses for a few seconds, in red if it needs you, then stays tinted with a count such as **2 new** and the newest title until you open the list. New rows have a dot there. An agent you are looking at doesn't count as new.

The agents button lists the ones that need you, then the ones that finished while you weren't looking, each with the end of what it said. Rest the pointer on one to read its whole last message above the list, or the question or usage limit it stopped at. Click it to go to the agent, or its × to dismiss it until its status changes again. `github.sh` also turns off Herdr's popups for these agents, but not its sounds. Helpers without a tab of their own aren't in the list, so they keep their popups, as does everything else. `install.sh` copies Herdr's popup for this, so run it again after a Herdr update.

The GitHub button groups notifications:

- **Needs you:** review requests, mentions, assignments and security alerts, in red.
- **Yours:** your own threads and CI runs.
- **Following:** the rest, except releases.
- **Releases:** folded until you click the group, as any group can be.

Click a notification to open it, at the comment or review the row quotes if there is one, or its × to dismiss it; either marks it read, as **mark all read** does for a group. The copy icon beside the × copies the link to its pull request, issue or page, as it does for Jira issues and Mattermost messages. That needs `gh auth refresh -h github.com -s notifications`. The list holds the newest 50 from GitHub. Rest the pointer on a pull request or issue to read above the list its state, size, checks and review, and what others did since you last read it, or else the last thing someone did.

An open pull request has a green check when all of its checks passed, a red cross when one failed and a yellow dot while they run. Its row also has buttons for what you can do to it. Each takes a second click to confirm, which hides the others, then shows its progress there and in the bar:

- **Approve:** on someone else's open pull request that asks for your review or that you can write to.
- **Merge:** once GitHub says it can be merged, in the way you last merged there, which the second click names: **Merge?**, **Squash?** or **Rebase?** It doesn't show while any check, required or not, is failing or still running.
- **Approve & merge:** when your approval looks like all that is missing: GitHub waits for a review, and no check is failing or running. If it still can't be merged, your approval stays and the list says why.

All of them act on the commit you were shown. If someone has pushed since, nothing happens, and the list says so. The row goes away and is marked read once you merge it, or once you approve one that you can't merge yet.

**Unread** and **Read** at the foot of the GitHub list choose what it shows. Read ones are those among your newest 50 notifications, in a group of their own under the unread ones. **Open**, **Merged** and **Closed** hide pull requests and issues in that state; a draft counts as open, and a release always shows. The bar counts every unread one.

The three dots beside the buttons, when there are any, swap them for what else you can ask for, each with one click:

- **Review:** comments `@coderabbitai review` as you, where CodeRabbit is at work, for a review of what changed since its last one.
- **Rebase:** comments `@dependabot rebase` as you, on a pull request of Dependabot's that you can write to.
- **Re-run failed checks:** starts the failed jobs of its GitHub Actions runs again.
- **Investigate:** asks an agent why the checks failed, and to tell you before it changes anything. The first click shows who gets it. That is the open agent whose title or transcript names the pull request, then one in a clone of its repository, on any machine. One that is waiting for your answer is passed over. With none, it offers to start `claude` in a clone on this Mac, in the background.

The row stays, and one that you used isn't offered again for 10 minutes or until the next commit.

Jira comes from [jira-arriba](https://github.com/arriba-tools/jira)'s login, and is left out when that isn't installed. It lists other people's comments, status changes and assignments on issues you are assigned, reported or watch, one row per issue, grouped into Needs you, Comments, Moved and Finished. Edits to other fields, such as the sprint or priority, and changes by apps don't count. The list's filters turn off issues that are assigned to you, that you reported or that you only watch, and reach back 1, 3 or 7 days. Rest the pointer on an issue to read all of its updates above the list, with whole comments. An issue leaves the list when you comment on or change it, or open or dismiss it here, until someone changes it again. Opening or dismissing it also marks its notifications read in Jira, which needs jira-arriba 1.8.0.

Mattermost has a button once you sign in, from **Mattermost** in Fleet's settings. It lists each channel with unread messages, except muted ones: direct messages and mentions of you under Needs you, the rest under Unread, with the newest message or the one that mentions you. Rest the pointer on a channel to read its newest 20 unread messages above the list. Click it to open that message in the browser, or its × to mark the channel read in Mattermost too. Replies count as messages of their channel, so collapsed reply threads aren't followed.

Signing in takes a username and password, and a two-factor code if you use one, but not a single sign-on. The password goes to the server through a pipe and is never saved. The session is kept in the login keychain and lasts as long as the server allows. When it ends, the button says so and a click signs in again. **Sign out** in the settings ends it.

Run `github.sh` again if your bar still runs under Fleet too.

## What it runs

| Command | When |
|---|---|
| `hc machine ls --json` | every 30 s |
| `wait-arriba print --json`, `ps` and load on each machine, over hc | every 10 s, while Fleet is visible |
| `hc read` of an agent's terminal | when it finishes or needs you |
| `gh api notifications` | every 2 min, and again for the read ones while the list shows them |
| `gh api graphql` for the pull requests and issues in the list | when one is new or changes, every 2 min for open pull requests, and when the pointer rests on one |
| `gh api` to approve or merge a pull request | when you click its button twice |
| `gh api` to comment on a pull request or start its failed checks again | when you click its button |
| `mods/fleet/finder.py` on each machine with an open agent | when you open the ⋯ of a pull request with failed checks |
| `jira-arriba auth status`, `jira-arriba auth token` and one Jira search with `curl` | every 2 min, while Herdr is visible |
| requests to your Mattermost server for its channels, and the messages of those with something new | every 2 min once you sign in |
| requests to OpenRouter for the balance of each account in `fleet-credits.json` | every 10 min |
| `jira-arriba inbox read` | when you open or dismiss an issue in the list |
| `aws ec2 describe-instances` for each picked profile | every 5 min |
| `aws pricing get-products`, or `aws ec2 describe-spot-price-history` for spot, both free | every 6 h for each type that runs |
| `aws sts get-caller-identity` for each picked profile, then `aws ce get-cost-and-usage` for each AWS account, $0.01 each | every 6 h, while EC2 cost is shown |
| a Python script counting tokens on each machine | every 5 min |
| `gh api graphql` for the pull requests and issues an agent links to | when its list opens, at most once a minute each |
| `sidebar/wrote.py` on an agent's machine | when the pointer rests on the agent, at most every 20 s |
| `sips` or `qlmanage` for each output shown | when its agent's list first shows it |

The token script reads only what each transcript gained since its last run, and keeps its place in `~/.cache/herdr-fleet/usage-v1.json`, the only file Fleet keeps. Agent status comes from Herdr live. Fleet makes no network requests itself; `gh`, `curl` and `aws` do.

Tag a runner with `hc label <terminal> task=... role=...`.

## Development

```sh
node --test mods/fleet/*.test.mjs sidebar/*.test.mjs
```
