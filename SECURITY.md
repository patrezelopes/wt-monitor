# Security

## Reporting a vulnerability

Please report security problems privately through GitHub's **private vulnerability reporting** (the *Security* tab of the repository, "Report a vulnerability"), not in a public issue. Include the version, how to reproduce it and the impact you see.

## Threat model

wt-monitor is a local tool for a single user's machine, for Linux and macOS. The Office remains Linux-only.

**Always on (no terminals):**
- Listens on `127.0.0.1` only and rejects any `Host` header other than `127.0.0.1:<port>` / `localhost:<port>` (DNS-rebinding protection).
- `POST /event` requires the custom header `X-WT: 1`, which makes browsers send a CORS preflight that the server never approves, so other web pages cannot inject events.
- The preview reads Claude Code transcripts only for worktrees inside the watched root; paths are validated (absolute, no `..`, symlinks resolved, must contain `.git`).
- Process metadata comes from `/proc` on Linux and from `libproc`, Mach and `sysctl` on macOS. The macOS backend only includes processes of the current user, and the server still only exposes processes whose cwd is inside the watched root. Desktop notifications use `notify-send` on Linux and `osascript` on macOS; the title and body are passed as arguments, never as AppleScript source.
- The dashboard reads process metadata and shows processes, commands and transcript excerpts to **anyone who can reach the port**. On a machine shared with other users, other local users can see them: `127.0.0.1` is not private between users.

**Open in editor:** `POST /api/open` starts the editor installed on your machine on a worktree. It needs the same token and `X-WT: 1` header as the terminals, and is unavailable when neither terminals nor control is enabled (no token exists). The command comes only from `WT_EDITOR` or a fixed list, never from the request; the path must be a valid worktree inside the root and is passed as one argument, with no shell involved.

**Terminals (opt-in with `--terminals`, Linux and macOS):** the dashboard can start a login shell (or run `claude` in one) in a worktree. That is remote-code-execution capability for whoever is authorised, so:
- It is **off by default**; every `/api/terminals*` and `/ws/term/*` route answers 404 unless started with `--terminals` (or `WT_TERMINALS=1`).
- Authorisation is a 256-bit secret kept in a file that only you can read (`~/.config/wt-monitor/token`, mode `0600`, directory `0700`). It is **never returned by any API** — you receive it once through the fragment of a link (`/#token=…`, which browsers never send to the server) printed by `wt-monitor --print-token` / `make open-terminals`. Other local users, who can reach the port, cannot obtain it.
- Mutating requests need the token **and** the `X-WT: 1` header (preflight again); the WebSocket needs the token as its first message and an `Origin` equal to the dashboard's own, so no third-party site can open a shell.
- Only two kinds exist, `shell` and `claude`; the client cannot choose a command. The working directory must be a valid worktree inside the root.
- Only terminals **started by the panel** are managed; it never attaches to other terminals. At most 16 at a time; each is killed (SIGHUP, then SIGKILL) when closed.
- The token is compared in constant time. Anyone holding it can run commands as your user: treat it like an SSH key and rotate it by deleting the file and restarting.

**Priority control (opt-in with `--control`, Linux only):** the dashboard can move the processes of a worktree between cgroups and set `cpu.weight`, `memory.high` and `memory.low` on them. On macOS the feature is reported as unavailable and no mutation is performed. It cannot run commands, and it can only touch what your user can already touch, but it can slow your own processes down, so it is guarded like the terminals:
- It is **off by default**; every `/api/control*` route answers 404 unless started with `--control` (or `WT_CONTROL=1`).
- Changes need the **same token** (never returned by an API) and the `X-WT: 1` header; `GET /api/control` only tells you whether you are authorised. The worktree must be valid and inside the root; levels and limits are a closed set (`baixa|normal|alta`, whole GiB from 0 to 1024).
- It never sets `memory.max` and never kills a process: the worst a limit does is throttle a worktree. The panel never moves itself.
- It only moves processes whose working directory is inside a worktree under the root, and only into cgroups it created itself (`wtm-*`) in the slice systemd delegated to your user. Anything the kernel does not let your user move is skipped.
- A stolen token therefore lets an attacker deprioritise or throttle your worktrees, not read data or run code; for code execution see the terminals above, which use the same token.

**Office (separate service, `office/`, Linux only for now):** its own routes are `GET` and read-only, and it makes no outside requests.
- `/mon/*` and `/ws/term/*` relay a **closed list** of wt-monitor routes on `127.0.0.1` (dashboard data, terminals, priority, editor, notifications). The Office never reads, stores or adds the wt-monitor token: your browser sends it and wt-monitor checks it, so without the token nothing can be run. Anyone holding it can run commands as your user from the Office too.
- Relayed changes also need the `X-WT: 1` header, and the terminal WebSocket an `Origin` equal to the Office's own address.
- On loopback it needs no token and rejects any other `Host`, like the dashboard: **other local users can read your conversations and diffs**. Use `--require-token` on a shared machine.
- On any other address a 256-bit token is mandatory on every `/api/*` route. It is kept in a `0600` file and compared in constant time. There is no TLS: use an SSH tunnel or an HTTPS proxy.
- Diffs are served only for worktrees of the projects your conversations ran in, and only for files git lists as changed. The content of files such as `.env` and `*.pem` is never sent.
- Credentials in known formats are masked in conversations on a best-effort basis; treat the screen as sensitive.

**Out of scope:** attackers who already run code as your user (they can do anything), and exposing the port beyond loopback (don't: there is no TLS and no user authentication).
