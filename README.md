# wt-monitor

A small local dashboard that shows **what each of your Git worktrees is doing**: CPU, memory, threads, CPU affinity and — if you use [Claude Code](https://claude.com/claude-code) — what each agent session is working on and when it finishes a task.

Single static binary, **zero dependencies** (Rust standard library only), for Linux and macOS. Linux reads `/proc`; macOS uses `libproc`, Mach and `sysctl`. The UI is one HTML file embedded in the binary.

> 🇧🇷 [Leia em português](README.pt-BR.md)

| Overview (dark) | Overview (light) |
|---|---|
| ![overview](docs/img/overview.png) | ![overview, light](docs/img/overview-light.png) |

| Session detail: agents, skill and who is talking to whom | Arena (the playful view) |
|---|---|
| ![session](docs/img/session.png) | ![arena](docs/img/arena.png) |

| Terminals started by the panel (opt-in), four side by side | Priority tab (opt-in): CPU level, focus and memory limits |
|---|---|
| ![terminals](docs/img/terminals.png) | ![priority](docs/img/priority.png) |

## Office: every account and repository on one screen

Use **one Claude account per repository** and follow all of them together: agents at work, questions waiting for you, conversations, code changes and what the agents did on ClickUp.

![Office](docs/img/office.png)

| Code changed by each conversation | Accounts per folder |
|---|---|
| ![code](docs/img/office-code.png) | ![accounts](docs/img/office-accounts.png) |

```bash
make office          # http://127.0.0.1:8770   (make office-demo to try it with fictional data)
make office-open     # once per browser: allows starting tasks, terminals and the IDE
make office-install  # keep it running as a service, started at login
```

- **[Getting started](docs/getting-started.md)**: install, connect your agents and follow the first task.
- **[Set up one account per repository](docs/accounts.md)**: a small `folder = account` file, and `claude` switches by itself.
- **[Office guide](docs/office.md)**: the screens, service, dock shortcut, configuration, VPS and container.

Terminals, machine usage, priority and your IDE are there too, provided by wt-monitor. The Office is a separate, optional service and is currently **Linux-only**. The rest of this page is about the wt-monitor dashboard.

## Features

- **Per-worktree view** – processes are grouped by the nearest directory containing `.git` (a file in linked worktrees, a folder in normal repos). Branch, status, CPU %, memory, threads and 60 s history charts; CPU affinity and last used core are shown on Linux.
- **Agents, skills and sub-agents** – for Claude Code worktrees it shows which agents are running (the main agent plus each running sub-agent with its type and model), the **skill** in use, the tool each sub-agent is on, and **who is talking to whom** (delegations, `SendMessage`, completions). A status is derived for each worktree: *working*, *waiting for you*, *idle* or *at the limit* (see [How status is derived](docs/architecture.md#status)).
- **Session detail** – click a worktree to open a drawer with tabs: overview, agents (topology + conversation between agents), live activity feed (prompts, agent messages, tool calls, results) and processes.
- **Two looks, one switch** – *Overview*, a dense table in the style of modern dashboards (dark and light, follows your system), and *Arena*, where each worktree is a small robot with its sub-agents wired to it and message packets travelling between them. It types when busy, sleeps when idle, celebrates when a task finishes, and earns XP/levels. Respects `prefers-reduced-motion`.
- **Terminals (opt-in)** – open real terminals — a login shell, or `claude` — inside the dashboard, grouped by worktree and shown 1, 2 or 4 at a time. Only terminals **started by the panel** are managed. See [Terminals](#terminals-opt-in).
- **CPU contention** – each worktree shows how long it spent *waiting for a core* (queue %), next to the system's CPU pressure (PSI), with an alert when a worktree is starved. See [Prioritising work](#prioritising-work-cpu-and-memory).
- **Prioritise work (opt-in)** – give a worktree high or low CPU priority, put one in **Focus**, and cap or protect its memory, all reversible, so a priority task is not slowed down by the others. Nothing is ever killed. Uses cgroup v2; see below.
- **Open in your editor** – the session drawer has an *Open in code* button that opens the worktree in the editor installed on your machine (VS Code, Cursor, VSCodium, Windsurf or Zed; or whatever `WT_EDITOR` says). Same token as the terminals, so it needs `--terminals` or `--control` (on by default with `make install`).
- **Resume a session** – the session drawer has a *Resume session* button that opens a new terminal and runs `claude --resume` on the worktree's most recent conversation, even after Claude has exited. Needs terminals enabled.
- **Filters, search and pins** – filter by status, search by worktree, branch, agent or skill (`Ctrl K`), and ★ pin the worktrees you care about; they stay on top even with no running processes.
- **Desktop notifications** (via `notify-send` on Linux and `osascript` on macOS) for high CPU / memory in a worktree, high system memory, **when an agent finishes a task** (with its last message), and **when an agent is waiting for you**: a permission prompt or a question left unanswered.
- **Per-core CPU bars**, system memory and load.

### Platform support

| Area | Linux | macOS |
|---|---|---|
| Worktrees, processes, CPU, memory, agents, transcripts and hooks | yes | yes |
| Terminals, open in editor and desktop notifications | yes | yes |
| Queue wait, PSI and CPU contention alerts | yes | no — shown as unavailable |
| CPU affinity and last used core | yes | no — shown as unavailable |
| CPU/memory priority control | cgroup v2 | unavailable, with no substitute |
| Start at login (`make install`) | systemd user service | launchd user agent |
| Office | yes | Linux-only for now |

## How is this different?

wt-monitor sits in a different place from tools such as [Orca](https://github.com/stablyai/orca) and [Compozy](https://github.com/compozy/compozy). Those are workspaces and orchestrators: you run your agents *inside* them (Orca is a desktop IDE with a worktree per task; Compozy is a daemon that owns sessions, tasks and automations). wt-monitor is a lightweight **observer**:

- It watches the agents you **already run**, in any terminal, without changing how you work.
- It puts what the agents do (sub-agents, skills, who is talking to whom) **next to what the machine does** (CPU, memory and CPU affinity per worktree).
- It is a single binary with no Rust dependencies, no network requests and a loopback-only server.
- It owns only the terminals **it starts itself**, and only if you opt in.

Things the dashboard deliberately does **not** try to be (the optional [Office](docs/office.md) does show diffs): an editor, an embedded browser, a diff reviewer, an SSH client, a mobile app or a scheduler. If you want those, use a tool built for them; nothing stops you from using both (we have not tested that).

This comparison is based on the projects' public READMEs and docs as of October 2026. If something is out of date, please [open an issue](https://github.com/patrezelopes/wt-monitor/issues).

## Quick start

New here? The **[getting started guide](docs/getting-started.md)** goes from installation to following your first task, with pictures. The short version:

Requirements: Linux or macOS, a Rust toolchain (`cargo`) and `git`. For desktop notifications, Linux uses `notify-send` (package `libnotify-bin`); macOS uses the built-in `osascript`.

```bash
git clone https://github.com/patrezelopes/wt-monitor && cd wt-monitor
make run                                # watches ~/dev on port 8765
make run ROOT=~/code PORT=9000          # or choose the root directory and port
```

Open <http://127.0.0.1:8765> (`make open`). To try the UI with fake data, add `?demo` — e.g. <http://127.0.0.1:8765/?demo&mode=fun>.

Everything is a `make` target — see [Make targets](#make-targets) or run `make help`.

### Start at login (Linux, systemd user service)

```bash
make install            # builds, installs to ~/.local/bin and enables + starts the user service
make status             # is it running?   (make logs to follow the logs)
make linger             # optional: start at boot, before you log in
```

`make install ROOT=~/code PORT=9000` bakes a different root/port into the unit. Remove it with `make uninstall`.

### macOS

The core dashboard, terminals, notifications and editor work on macOS. To run it in the foreground, use `make run` (add `TERMINALS=1` to opt in to terminals) and `make open`. `make install` installs the binary and a **launchd user agent** that starts it when you log in, with terminals enabled unless you pass `TERMINALS=`. Use `make status`, `make logs`, `make restart` and `make uninstall` to manage it. The agent lives in `~/Library/LaunchAgents/wt-monitor.plist`; its logs are in `~/Library/Logs/wt-monitor.log` and `wt-monitor.err.log`. A LaunchAgent starts at login, not before login, and the Office is not supported on macOS.

`make install` also accepts `ROOT=`, `PORT=` and `PREFIX=`; `CONTROL=` has no effect on macOS. The LaunchAgent uses the `gui/<uid>` launchd domain by default; override `LAUNCHCTL_DOMAIN=user/<uid>` if you install it from a session without a GUI.

Queue wait, PSI, CPU affinity and priority control are Linux-only. The API sends `null` for the unavailable sensors and the panel says so instead of displaying zero. `--control` is accepted but reports that priority control is unavailable; it does not change the system.

## Agent notifications (Claude Code hook)

Claude Code can run a command when an agent finishes responding (the `Stop` hook). `hook/wt-agent-hook` posts the agent's last message to the dashboard, which shows it and raises a notification.

```bash
make hooks                              # all of ~/.claude and ~/.claude-*  (idempotent)
make hooks CONFIG_DIRS=~/.claude        # or only specific config dirs
make hook-test                          # fake "task finished" event, to see it work
make hooks-uninstall                    # remove it again
```

It copies the script to `~/.local/bin/wt-agent-hook` and adds a `Stop` hook to each `settings.json`, saving a `settings.json.bak-wt-monitor` backup first. Already-open Claude sessions may need a restart to pick the hook up. If the dashboard is not running the hook exits silently and never blocks the agent. See [docs/agent-hook.md](docs/agent-hook.md).

## Configuration

Command line: `wt-monitor [root=~/dev] [port=8765] [--terminals] [--control]` (or `ROOT=`/`PORT=`/`TERMINALS=1`/`CONTROL=1` with `make`). `wt-monitor --print-token` prints the terminals' authorisation token (creating it if needed) and exits. Settings are environment variables (set them with `Environment=` in the systemd unit):

| Variable | Default | Meaning |
|---|---|---|
| `WT_CPU_PCT` | `300` | Worktree CPU alert threshold (100 = one core) |
| `WT_CPU_SECS` | `20` | Seconds above the CPU threshold before alerting |
| `WT_MEM_GB` | `4` | Worktree memory alert threshold (sum of RSS) |
| `WT_SYS_MEM_PCT` | `90` | System memory usage alert threshold |
| `WT_WAIT_PCT` | `30` | Linux only. Queue-wait alert threshold: % of a worktree's ready time spent waiting for a core |
| `WT_WAIT_SECS` | `15` | Linux only. Seconds above that threshold before alerting |
| `WT_TERMINALS` | _(off)_ | `1` enables terminals, same as `--terminals` |
| `WT_CONTROL` | _(off)_ | Linux only. `1` enables priority control, same as `--control` |
| `WT_EDITOR` | first of `code`, `cursor`, `codium`, `windsurf`, `zed` found | Editor command for the drawer's *Open in…* button, e.g. `cursor` or `code --new-window` |
| `WT_NOTIFY_CMD` | _(off)_ | Shell command run for every notification, e.g. to forward it to Home Assistant. See [External notifications](#external-notifications-home-assistant-alexa) |
| `WT_NOTIFY_EVENTS` | _(all)_ | Comma-separated events passed to `WT_NOTIFY_CMD`: `ask`, `done`, `cpu`, `wait`, `mem`, `sysmem` |
| `WT_TOKEN_FILE` | `$XDG_CONFIG_HOME/wt-monitor/token`, else `~/.config/wt-monitor/token` | Where the terminals' token is kept (mode `0600`) |

Each alert fires once, re-arms when the value returns to normal, and waits at least 2 minutes before repeating. The hook honours `WT_PORT` if you changed the port.

### External notifications (Home Assistant, Alexa)

wt-monitor makes no network requests by itself. If you want notifications somewhere else (Home Assistant, an Alexa announcement, your phone), set `WT_NOTIFY_CMD`: it is run with `sh -c` next to every desktop notification, with `WT_EVENT` (`ask` when an agent is waiting for your answer or permission, `done`, `cpu`, `wait`, `mem`, `sysmem`), `WT_WORKTREE`, `WT_TITLE`, `WT_BODY` (plain text), `WT_URGENT` (`0`/`1`) and `WT_NOTIFY_JSON` (all of it as one JSON object) in its environment. It runs in the background and is killed after 10 s; failures go to the service log. The command only ever comes from the environment.

`WT_EVENT=wait` only occurs on Linux, where queue contention is measured.

For Home Assistant, [`contrib/home-assistant`](contrib/home-assistant) has a [step-by-step guide](contrib/home-assistant/README.md), a script that POSTs the JSON to a webhook and an automation that announces it on an Echo through [Alexa Media Player](https://github.com/alandtse/alexa_media_player):

```bash
install -m755 contrib/home-assistant/wt-notify-ha.sh ~/.local/bin/
echo 'http://homeassistant.local:8123/api/webhook/<your-webhook-id>' > ~/.config/wt-monitor/ha-webhook
chmod 600 ~/.config/wt-monitor/ha-webhook
systemctl --user edit wt-monitor   # add: [Service] Environment=WT_NOTIFY_CMD=%h/.local/bin/wt-notify-ha.sh WT_NOTIFY_EVENTS=ask
```

URL parameters: `?mode=sober|fun|term` (`term` only when terminals are enabled), `?theme=dark|light`, `?layout=1|2|4` (terminal panes side by side), `?demo`, and with `?demo` also `?open=<worktree name>&tab=agents|activity|procs|overview|prio`; `?demo&mode=term&layout=4` shows simulated terminals.

## Terminals (opt-in)

The dashboard can run terminals itself. This is **off by default**: it lets a web page start shells as you, so read [SECURITY.md](SECURITY.md) first.

```bash
make run TERMINALS=1          # or: wt-monitor --terminals   (WT_TERMINALS=1 also works)
make install                  # Linux: systemd user service (terminals+control ON); macOS: LaunchAgent (terminals ON)
make install TERMINALS=       # same, without terminals (CONTROL= turns the Linux control off)
make open-terminals           # opens the dashboard with the one-time token in the link
```

On macOS `make install` creates a LaunchAgent; run `make open-terminals` afterwards to authorize the browser.

A random 256-bit secret is created on first use in `~/.config/wt-monitor/token` (mode `0600`) and is never returned by the API. `make open-terminals` opens `http://127.0.0.1:8765/#token=…` once; the browser remembers the token (the fragment is never sent to the server) and the link is cleaned from the address bar. Without the token the *Terminals* tab explains how to get it and its buttons stay disabled.

- **Tab "Terminais"**: pick a worktree and click *Novo terminal* (a login shell in that worktree, so your `PATH`, `nvm` and per-folder account switching apply; it falls back to `/bin/bash` on Linux or `/bin/zsh` on macOS when `$SHELL` is not set, as in systemd user services) or *Novo Claude* (the same shell, with `claude` already typed). The session drawer has the same two buttons, plus *Resume session*, which runs `claude --resume <id>` on the worktree's latest transcript.
- **Sets**: terminals are grouped by worktree in tabs; the `1 / 2 / 4` switch shows that many side by side. Closing a tab kills the terminal's process group.
- **Copy and paste**: with text selected, Ctrl+C copies (without a selection it is still `^C`); Ctrl+Shift+C always copies and Ctrl+Shift+V pastes. The *Copiar* button at the top of each pane copies the selection, or the whole terminal when nothing is selected. If the program captures the mouse (Claude Code, `vim`, `htop`), hold **Shift** while dragging to select.
- **Reconnect**: terminals live in the server, not in the page. Reload or reopen the browser and they come back with the last 256 KB of output; ended terminals stay listed for 10 minutes with their exit code. At most 16 run at once.
- Only terminals **started by the panel** are managed; it never attaches to terminals you opened elsewhere.

The PTY and the WebSocket are implemented with the standard library only (no crates); the terminal emulator is [xterm.js](vendor/xterm/README.md), embedded in the binary.

## Make targets

`make` with no arguments prints this list. Variables you can override: `ROOT` (default `~/dev`), `PORT` (`8765`), `PREFIX` (`~/.local`), `TERMINALS` / `CONTROL` (`1` enables that opt-in feature), `CONFIG_DIRS` (Claude config dirs for the hook; default all).

| Target | What it does |
|---|---|
| `make build` | Build the optimized binary |
| `make run` | Run in the foreground on `ROOT`/`PORT` (`TERMINALS=1` enables terminals) |
| `make open-terminals` | Open the dashboard with the one-time terminal token in the link |
| `make open-control` | Linux only. Same link: the priority controls use the same token |
| `make open` | Open the dashboard in the default browser |
| `make test` | Unit tests |
| `make fmt` / `make fmt-check` | Format / check formatting |
| `make lint` | `clippy`, warnings are errors |
| `make js-check` | Syntax-check the page script (needs `node`) |
| `make check` | `fmt-check`, `lint`, `test`, `js-check`, Office tests (the `/proc` test is skipped outside Linux) and, on macOS, LaunchAgent rendering |
| `make e2e` | End-to-end tests of the terminals, of the priority control (moves real processes between cgroups and restores them) and in a real headless Chrome (CI runs `check` and `e2e`; the control test is skipped where cgroups are not delegated) |
| `make install` | Build, install to `PREFIX/bin` and start the user service: systemd on Linux, LaunchAgent on macOS. Terminals are ON unless `TERMINALS=`; Linux also enables priority control |
| `make uninstall` | Stop and remove the service and binary |
| `make restart` / `status` / `logs` | Manage the service (`logs` follows `journalctl` on Linux or tails `~/Library/Logs/wt-monitor*.log` on macOS) |
| `make linger` | Linux only. Start the service at boot, before you log in |
| `make hooks` | Install the Claude Code `Stop` hook (backs up each `settings.json`) |
| `make hooks-uninstall` | Remove the hook again |
| `make hook-test` | Send a fake "task finished" event to the running dashboard |
| `make screenshots` | Regenerate `docs/img/*.png` from demo data (needs Chrome) |
| `make clean` | Remove build artifacts |

## Prioritising work (CPU and memory)

Two parts, with very different risk:

**Measuring contention (always on, read-only).** The panel shows when a worktree is *waiting* for a core: the share of its ready-to-run time spent in the scheduler queue (`/proc/<pid>/schedstat`, summed over each process's threads), shown as **queue %** on each row and in the drawer, plus the system's **CPU pressure** (PSI, `/proc/pressure/cpu`) as a card. A worktree that waits too long (`WT_WAIT_PCT`, `WT_WAIT_SECS`) raises a *CPU contended* alert. If you only want to know *who is starving whom*, this is all you need.

Both parts are Linux-only. On macOS these sensors do not exist; the fields are `null`, the UI says they are unavailable and no contention alert is raised.

**Acting on it (opt-in, `--control`).** The *Priority* tab of the session drawer changes how the kernel shares the machine, using cgroup v2 in the slice your user already owns (`user@UID.service`, where systemd delegates `cpu` and `memory`):

| Control | What it does | Reversible |
|---|---|---|
| **CPU priority** low / normal / high | `cpu.weight` 25 / 100 / 400. Only matters when cores are contended; with idle CPU nobody is slowed down. | yes, at once |
| **Focus** | One worktree gets weight 1000, every other worktree 20, until you switch it off. | yes, one click |
| **Memory limit** (soft) | `memory.high`: past it the kernel throttles the worktree and pushes its pages to swap. **Nothing is killed**; the panel never sets `memory.max`. | yes |
| **Protect memory** | `memory.low`: under pressure the kernel takes memory from others first. | yes |

```bash
make run CONTROL=1        # or: wt-monitor --control   (WT_CONTROL=1 also works)
make install              # the service has it ON by default (CONTROL= turns it off)
make open-control         # same one-time token link as the terminals
```

How it works and what to know:

- Each worktree that needs a non-default setting gets its own cgroup (`wtm-<hash>`) next to `app.slice`, so it competes with your other apps as a peer. Its processes are moved in every second (new ones are caught too) and moved **back to the cgroup they came from** when you return to normal. A worktree at *normal* with no limits has no cgroup at all.
- **Memory limits only count memory allocated after a process joins the cgroup**: what it already holds is not charged to the new group. Terminals opened by the panel are placed in the group *before* anything runs, so they and everything they start are limited from the first byte. For processes that were already running, the limit covers their future growth.
- Processes moved out of a systemd scope (for instance a GNOME Terminal tab) are no longer in that scope while prioritised; they are returned when you go back to normal. Restarting the panel resets every priority to normal (processes that cannot be sent back stay in an empty-weight group of their own until they exit).
- It needs cgroup v2 with `cpu` and `memory` delegated to your user (the default on current Ubuntu/Fedora with a systemd user session). Otherwise the tab says why it is unavailable and nothing is changed. `memory.low` additionally needs the `memory_recursiveprot` mount option (systemd sets it by default).
- Each change requires the same token as the terminals; see [SECURITY.md](SECURITY.md).

## Example skills and agents

[`examples/`](examples/README.md) has generic, copy-ready versions of three roles that pair well with this dashboard: **PO intake** (request → spec → tasks), **Agile coach** (the one role that owns the task board) and **Agent orchestration** (parallel implementers, one worktree each, plus reviewers and QA). Copy them into `.claude/skills` and `.claude/agents`; running them shows the skill and the sub-agents in the dashboard.

## Pinning each worktree to its own CPU cores

This is Linux-only (`taskset` and cgroup CPU pinning do not have a macOS equivalent here).

The dashboard shows affinity; setting it is a one-liner, and children inherit it (to *prioritise* instead of pinning, see above):

```bash
cd ~/dev/wt-a && taskset -c 0,1 claude
cd ~/dev/wt-b && taskset -c 2,3 claude
# or with a cgroup:  systemd-run --user --scope -p AllowedCPUs=2-3 bash -c 'cd ~/dev/wt-b && claude'
```

Build tools size their worker pools from the machine's CPU count, not from affinity — also cap them (`make -j2`, `jest --maxWorkers=2`).

## Security & privacy

- Terminals and priority control, when enabled, are guarded by a token that is never exposed by the API, `Origin`/`Host` checks and a closed set of commands — details and threat model in [SECURITY.md](SECURITY.md).
- Listens on **127.0.0.1 only** and rejects any `Host` header other than `127.0.0.1:<port>` / `localhost:<port>` (DNS-rebinding protection).
- `POST /event` requires the custom header `X-WT: 1`, which forces a CORS preflight, so other web pages in your browser cannot inject fake events.
- The preview and agent views read Claude Code transcripts (and sub-agent transcripts) under `~/.claude*/projects/` **only for worktrees inside the watched root**; the requested path is validated and never used to read arbitrary files. Transcripts can contain sensitive content — the preview is as private as your loopback interface.
- Pins and XP are stored in your browser's `localStorage`; nothing is sent anywhere.
- Per-process details come from `/proc/<pid>/{cwd,stat,status,cmdline}` on Linux, and from `libproc`, Mach and `sysctl` on macOS. On macOS only processes of your own user are included; either way you only see processes you are allowed to inspect.

## How it works

See [docs/architecture.md](docs/architecture.md).

## Limitations

Linux and macOS. Priority control, queue wait, PSI, affinity and CPU pinning are Linux-only. On macOS, memory availability is estimated from free and inactive pages, so the percentage is not directly comparable to Linux's `MemAvailable`. Priority control needs cgroup v2 with `cpu` and `memory` delegated to your user, and it cannot limit memory a process already allocated. Terminals run your login shell and are limited to 16; they do not attach to sessions you started elsewhere. Memory is the sum of RSS, so pages shared between processes are counted more than once. Task detection relies on Claude Code's `Stop` hook, which fires after *every* completed response, not only long tasks. Agent, skill and *waiting for you* detection is **inferred from the transcript files** (their format is not a stable API) and is a best-effort heuristic. The UI uses Inter / JetBrains Mono when installed and falls back to system fonts; it makes no network requests. macOS notifications can be suppressed by System Settings; the dashboard does not require notification permission to run. The Office is not supported on macOS yet.

## Contributing & license

PRs welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Licensed under the [MIT License](LICENSE). Changes are listed in the [CHANGELOG](CHANGELOG.md); the third-party code we embed (xterm.js) is covered in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
