# Getting started

> 🇧🇷 [Leia em português](getting-started.pt-BR.md)

From installation to following your first task. The interface is in Portuguese; the names of the buttons appear here as they do on screen.

There are two panels, and you can use one or both:

| Panel | What it is for | Address |
|---|---|---|
| **wt-monitor** | CPU, memory and agents per worktree, terminals and priority | <http://127.0.0.1:8765> |
| **Escritório** (Office) | Tasks, conversations, code and board, across every account and repository | <http://127.0.0.1:8770> |

The Office can be opened alone to read. To start tasks and use terminals from it, wt-monitor must be running too.

## 1. Look before installing

Neither command reads your conversations; the data is fictional.

```bash
git clone https://github.com/patrezelopes/wt-monitor && cd wt-monitor
make office-demo        # open http://127.0.0.1:8770   (Ctrl+C to stop)
```

For wt-monitor, `make run` and then <http://127.0.0.1:8765/?demo>.

## 2. Install

The full installation below (both panels, installed as services) is for **Linux** with systemd. It needs **git**, a **Rust** toolchain (`cargo`), **Python 3.9+** and [Claude Code](https://claude.com/claude-code). For desktop notifications, `notify-send` (package `libnotify-bin`).

**macOS:** only the core wt-monitor is supported for now. Install it as a LaunchAgent with `make install ROOT=~/dev`, run `make hooks` if you use Claude Code, and then `make open-terminals`; notifications use the built-in `osascript`. Use `make status`, `make logs`, `make restart` and `make uninstall` to manage it. The launchd agent starts at login, with terminals enabled unless you use `make install TERMINALS=`. The Office and `make office-install` are Linux-only. Priority control and the queue/PSI sensors are unavailable on macOS and the panel says so.

```bash
make install ROOT=~/dev   # wt-monitor; ROOT is the folder that holds your repositories
make hooks                # tells the panel when an agent finishes or needs you
make office-install       # the Office
```

Both start by themselves when you log in. The Office runs from this folder, so do not move or delete it.

`make install` turns on terminals and, on Linux, priority control, which let the page run commands as you, protected by a token. To install without them: `make install TERMINALS= CONTROL=` (on macOS only `TERMINALS=` applies). Read [SECURITY.md](../SECURITY.md) before using it on a shared machine.

## 3. Unlock the browser

Until you do this, the Office is read-only. Once per browser:

```bash
make office-open        # Office
make open-terminals     # wt-monitor
```

The link carries the token, which works like a password. Do not share it.

## 4. One account per repository (optional)

If you use more than one Claude account, say which one each folder uses. It takes four steps: [One account per repository](accounts.md). With a single account, skip this.

![Accounts per folder](img/office-accounts.png)

## 5. Follow your first task

1. In the Office, choose a repository on the left.
2. Write what you need in **Nova tarefa** and click **Iniciar tarefa**. Claude opens in a terminal, in that folder and with its account. Sessions you start in your own terminal show up as well.
3. Watch the rooms. When Claude calls sub-agents, each one goes to the room of its role. Whoever needs an answer comes to your desk.

![Office](img/office.png)

4. Open **Código** to see what changed, file by file.

![Code](img/office-code.png)

5. When an agent asks something, click it and answer. If it is a choice or a permission, the button takes you to its terminal.

For every screen and option, see the [Office guide](office.md).

## 6. When the machine gets slow

In **Máquina**, open a worktree to give it more or less CPU, or to limit its memory. Nothing is killed, and **Normal** undoes it.

![Machine](img/office-machine.png)

## Updating

```bash
git pull && make hooks && make install
make office-install   # Linux only
```

Installing restarts wt-monitor: **terminals opened by the panel are closed** and priorities return to normal. Conversations are kept and can be resumed with **Retomar aqui**.

If you changed `ROOT`, `PORT` or turned something off, repeat the same options.

## If something goes wrong

| What you see | What to do |
|---|---|
| The page does not open | `make status` for wt-monitor, `systemctl --user status wt-office` for the Office |
| "Port already in use" | Use another: `make office-install OFFICE_PORT=8771` |
| No conversations in the Office | It shows the last 14 days of `~/.claude` and `~/.claude-*`. Start a session and wait a few seconds |
| Tasks and terminals are blocked | Run `make office-open` again in that browser. Check that wt-monitor was installed with terminals on |
| No notifications | Run `make hook-test`. If it works, restart the Claude sessions that were already open |
| A task opened with the wrong account | See **Contas por pasta** and the [account guide](accounts.md) |

To remove everything: `make office-uninstall && make hooks-uninstall && make uninstall`. Your conversations and repositories are not touched.
