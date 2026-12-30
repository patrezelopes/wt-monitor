# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **macOS support for the core dashboard.** Native `libproc`/Mach/`sysctl` sampling, POSIX terminals with per-OS constants, desktop notifications through `osascript`, editor discovery and a macOS CI job. API/UI now expose `platform` and capabilities; queue wait, PSI, affinity and last core are `null`/empty on macOS and the priority control reports itself unavailable.

- **macOS login service.** `make install` now installs a launchd user agent (with terminals on by default) and `make uninstall`, `make restart`, `make status` and `make logs` manage it. The agent starts at login, not before login.
## [0.6.1] - 2026-12-30

### Changed

- Office: the **wt-monitor** button carries the permission along, so a browser allowed to act in the Office no longer needs `make open-terminals` for the dashboard.
- The sampler and scheduler are split by platform: Linux keeps `/proc` and cgroup v2; macOS never touches cgroupfs. The single HTML still passes syntax checks on both systems, and the test that reads `/proc` in the Office is skipped outside Linux (the Office remains Linux-only).

### Documentation

- Office: running it as a service (logs, restart, what happens when the folder moves) and a shortcut in the Ubuntu dock.

## [0.6.0] - 2026-12-29

### Added

- **Office: every agent, account and repository on one screen.** A separate service in `office/` (`make office`, port 8770) with a pixel-art office, conversations grouped by repository, code diffs per worktree and the board actions made by each project's own orchestrator. It runs locally, on a VPS or in a container. See [docs/office.md](docs/office.md).

- **One Claude account per repository.** A `folder = account` file in `~/.config/wt-monitor/accounts` and a shell function that switches accounts by folder; the Office shows the map and flags conversations opened in the wrong account. See [docs/accounts.md](docs/accounts.md).

- **Work from the Office.** Start a task with the right account, reply to an agent, resume a closed conversation, use the terminals, see CPU and memory per worktree, change priority and open a worktree in your IDE. All of it goes through wt-monitor and needs its token (`make office-open`).

- **Switch between wt-monitor and the Office** with a button at the top of both.

- **Getting started guide**, from installation to following your first task: [docs/getting-started.md](docs/getting-started.md).

- **Pause external notifications from the panel.** When `WT_NOTIFY_CMD` is set, a **Avisos** button appears in the top bar to pause and resume it (for example, to silence the Echo Show) without restarting the service. The choice is saved in `~/.config/wt-monitor/notify-muted` and survives restarts. Desktop notifications are not affected. API: `GET /api/notify`, and `POST /api/notify` with `on=0|1` and header `X-WT: 1`.

- **Copy text from the terminals.** Ctrl+C copies when text is selected (without a selection it is still `^C`), Ctrl+Shift+C always copies, Ctrl+Shift+V pastes, and each pane has a **Copiar** button (the selection, or the whole terminal when nothing is selected). When the program captures the mouse (Claude Code, `vim`, `htop`), hold Shift while dragging to select. Copying also works over plain `http` from another machine on the network.

### Changed

- **Answered questions stop counting as pending right away.** The agent hook now also runs on `PostToolUse` for `AskUserQuestion` and sends a `kind: answered` event, so `/api/attention` (and "quem precisa de mim" on Alexa) drops the question as soon as you answer it instead of at the end of the agent's turn. Run `make hooks` again to add the entry.

### Fixed

- **The session drawer shows its title and close button again.** With terminals and the editor enabled, the action buttons pushed the worktree name, the pin and the close button out of view. The actions now have their own row.

## [0.5.0] - 2026-11-12

### Added
- **Terminals without an active worktree.** The Terminals tab always offers the watched root (`(raiz) name`) as a destination, so you can open a shell or Claude there before any worktree exists. `POST /api/terminals` accepts the root as `path`; anything else outside a worktree is still refused. Terminals in the root are not placed in a worktree cgroup.
- **External notifications (opt-in, `WT_NOTIFY_CMD`).** Every notification can also run a command of your choice, with the event in `WT_EVENT`, `WT_WORKTREE`, `WT_TITLE`, `WT_BODY`, `WT_URGENT` and `WT_NOTIFY_JSON`; `WT_NOTIFY_EVENTS` picks which events (`done`, `cpu`, `wait`, `mem`, `sysmem`). It runs in the background and is killed after 10 s. The command only comes from the environment, and nothing is sent anywhere unless it is set.
- **"Waiting for you" notifications.** The agent hook now also handles `Notification` (`permission_prompt`, `elicitation_dialog`: Claude Code only sends it after the prompt has waited ~6 s) and `PreToolUse` for `AskUserQuestion` (notifies only if the question is still unanswered after `WT_ASK_DELAY` seconds, default 10, checked in a detached process so the agent is never delayed). They raise a desktop notification and the `ask` event for `WT_NOTIFY_CMD`. Run `make hooks` again to add the new entries.
- `GET /api/attention`: read-only summary for voice assistants: open agents, busy agents and who is waiting for you (with the question), from the `ask` events; an entry clears when that session's next `Stop` arrives, after 30 min, or when the worktree has no Claude process.
- `contrib/home-assistant`: a script that posts the event to a Home Assistant webhook, an automation that announces it on an Echo through Alexa Media Player, and a voice automation ("Alexa, status dos agentes", "Alexa, quem precisa de mim") built on `/api/attention`.

### Fixed
- Terminals: closing a pane right after a render could raise `TypeError: Cannot read properties of undefined (reading 'el')` when fitting the panes on the next frame.
- CI was red since 0.4.0 (`cargo fmt --check` on `src/terms.rs`, and a browser test still expecting a worktree as the first terminal option).

## [0.4.0] - 2026-11-01

### Added
- **Resume a session in a new terminal.** A *Resume session* button in the session drawer opens a terminal and runs `claude --resume <id>` with the most recent conversation of that worktree, even if Claude has already exited. `POST /api/terminals` accepts `kind=resume`; the session id is read from the transcript file name on the server (never from the request) and checked to be hex and dashes only.
- **Open a worktree in your editor.** An *Open in code* button in the session drawer launches VS Code (or Cursor, VSCodium, Windsurf, Zed, or `WT_EDITOR`) on the worktree. `GET/POST /api/open`, guarded by the same token as the terminals; the command never comes from the request.
- **CPU contention, always on.** Each worktree shows its *queue %* (the share of its ready-to-run time spent waiting for a core, from `/proc/<pid>/task/*/schedstat`) and the dashboard shows system CPU/memory pressure (PSI). New alert *CPU contended* (`WT_WAIT_PCT`, `WT_WAIT_SECS`).
- **Priority control (opt-in, `--control` / `WT_CONTROL=1`, `make install CONTROL=1`).** A *Priority* tab in the session drawer: CPU level low / normal / high (`cpu.weight` 25 / 100 / 400), **Focus** on one worktree (1000 against 20 for the others), a soft memory limit (`memory.high`) and memory protection (`memory.low`), through cgroup v2 in the slice systemd delegates to the user. Reversible: processes go back to the cgroup they came from. Nothing is ever killed (`memory.max` is never set). Terminals opened by the panel are born inside their worktree's cgroup, so memory limits cover everything they start.
- `GET /api/control`, `POST /api/control`, `POST /api/control/focus`, guarded by the same token as the terminals.
- `make open-control`, `scripts/e2e-control.mjs` (moves real processes between cgroups and checks that high priority wins a shared core) and browser tests for the Priority tab.
- `examples/`: generic skills and agents to copy into your projects: PO intake, Agile coach and agent orchestration (skill + orchestrator agent).

### Changed
- **`make install` now enables terminals and priority control by default.** Pass `TERMINALS=` and/or `CONTROL=` (empty) to install without them. `make run` is unchanged (both off unless asked).
- **Activity tab is readable.** Agent and user messages render Markdown (bold, italics, lists, headings, tables, code blocks, links), and Claude Code's XML-like tags (`<task-notification>`, `<system-reminder>`…) become labelled cards with the status as a badge. One-line spots (finished-task list, sub-agent conversation, Arena bubbles) show the text without markup. Everything is escaped before it becomes HTML.
- CPU is shown as a percentage of the whole machine (100% = all cores) instead of per-core percentages above 100%, with the raw cores in the tooltip.
- The session drawer header no longer wraps the close button on long worktree names.

## [0.3.1] - 2026-10-29

### Added
- README section "How is this different?" positioning wt-monitor as a lightweight observer next to workspace and orchestrator tools.

### Documentation
- The README now documents `--print-token`, `WT_TERMINALS`, `WT_TOKEN_FILE`, the `mode=term` and `layout` URL parameters, and links the changelog and the third-party notices.

### Fixed
- The `Makefile` finds `cargo` in `~/.cargo/bin`, so `make` works from shells where rustup's directory is not on `PATH`.

## [0.3.0] - 2026-10-29

### Added
- **Terminals started by the panel (opt-in).** A new *Terminals* view runs real terminals (a login shell, or `claude` in one) in a worktree, rendered with xterm.js. Open several, group them by worktree, show 1, 2 or 4 side by side, close and reconnect (the last 256 KB of output is replayed). Buttons in the session drawer open a terminal or Claude directly in that worktree. Start with `--terminals` / `make run TERMINALS=1` / `make install TERMINALS=1`.
- `wt-monitor --print-token` and `make open-terminals`: the authorisation secret lives in a `0600` file and is delivered to the browser once, through the fragment of a link.
- `make e2e`: end-to-end tests for the terminals over HTTP/WebSocket and in a real headless Chrome; run by CI.
- `SECURITY.md` with the threat model, and `THIRD_PARTY_NOTICES.md`.

### Notes
- Still **zero Rust dependencies**: the PTY uses the libc that `std` already links, and WebSocket (handshake, SHA-1, base64, framing) is implemented in `src/ws.rs` with the RFC 6455 test vectors. The UI embeds xterm.js 5.5.0 (MIT) under `vendor/xterm/`; it makes no network requests.
- Terminals are **off by default**. See [SECURITY.md](SECURITY.md) before enabling them.

## [0.2.0] - 2026-10-29

### Added
- **Agents, skills and sub-agents.** For worktrees running Claude Code the dashboard now shows the main agent and each running sub-agent (type, model, current tool), the skill in use, and who is talking to whom (delegations, `SendMessage`, completions), all derived from the session transcripts.
- **Derived worktree status**: *working*, *waiting for you*, *idle* or *at the limit*.
- **Session drawer** with tabs (overview, agents, activity, processes), opened by clicking a worktree. The agents tab draws the agent topology with message packets travelling between agents.
- **Branch** of each worktree (read from `.git/HEAD`), status filters, and search by worktree, branch, agent or skill (`Ctrl K`).
- **Light theme** (follows the system; `?theme=dark|light` overrides it).
- `GET /api/preview` accepts `n`, `b` and `subs=1`; `/api` groups carry `branch`.
- `?demo` now simulates agents, skills and sub-agents; `make screenshots` regenerates the four documentation images.
- `Makefile` covering build, run, quality checks, the systemd user service and the Claude Code hook (`make help`); `make hooks-uninstall`; a CI workflow that runs `make check`.
- Documentation: README in English and Portuguese, `docs/architecture.md`, `docs/agent-hook.md`, `CONTRIBUTING.md`.

### Changed
- **The UI was redesigned**: a dense table-based *Overview* and a refined *Arena* (geometric characters instead of emoji, sub-agents wired to the main agent). No webfonts or network requests; Inter / JetBrains Mono are used when installed.
- Installation moved from `install.sh` to `make install`; the systemd unit is generated from `contrib/wt-monitor.service.in`.
- `install-hooks.py` discovers every `~/.claude-*` directory instead of a fixed list.

### Fixed
- The activity feed and agent detection ignore `api-request-blob` transcript lines, which duplicate request payloads and produced repeated messages.

### Notes
- Agent, skill and *waiting for you* detection is inferred from transcript files, whose format is not a stable API; treat it as best-effort. See [docs/architecture.md](docs/architecture.md#status).

## [0.1.0] - 2026-10-28

### Added
- Initial release: per-worktree CPU, memory, threads and CPU affinity from `/proc`; alerts with desktop notifications; Claude Code `Stop` hook for "task finished" events; session preview; pins; playful view; systemd user service.

[Unreleased]: https://github.com/patrezelopes/wt-monitor/compare/v0.6.1...HEAD
[0.6.1]: https://github.com/patrezelopes/wt-monitor/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/patrezelopes/wt-monitor/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/patrezelopes/wt-monitor/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/patrezelopes/wt-monitor/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/patrezelopes/wt-monitor/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/patrezelopes/wt-monitor/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/patrezelopes/wt-monitor/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/patrezelopes/wt-monitor/releases/tag/v0.1.0
