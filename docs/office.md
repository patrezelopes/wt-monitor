# Office

> 🇧🇷 [Leia em português](office.pt-BR.md)

One screen for all your Claude Code agents, across every account and repository: start tasks, reply, see who is waiting for you, what changed in the code and what was done on the board. The interface is in Portuguese.

![Office](img/office.png)

It is a separate service from the wt-monitor dashboard, in `office/`. It needs Python 3.9 or newer and git, with nothing else to install. On its own it is **read-only**. Terminals, machine data, priority and the editor come from the wt-monitor on the same machine, which also decides who may act. Neither makes requests to the outside.

The Office is currently **Linux-only**: its live-session detection reads `/proc`, and service installation uses systemd.

## Use it

```bash
make office          # http://127.0.0.1:8770
make office-demo     # the same, with fictional data
make office-open     # open with the wt-monitor token: unlocks terminals, tasks, priority and the editor
make office-install  # keep it running as a systemd user service
```

To use one Claude account per repository, see [One account per repository](accounts.md).

Opening the Office with the token is enough: its **wt-monitor** button takes the permission to the other dashboard, with no need for `make open-terminals`.

### As a service

`make office-install` creates `wt-office.service`, separate from `wt-monitor.service`. It starts when you log in and restarts if it fails.

```bash
systemctl --user status wt-office      # is it running?
systemctl --user restart wt-office     # after changing the code or switching branches
journalctl --user -u wt-office -f      # logs
make office-uninstall                  # stop and remove it
```

`make status`, `make logs` and `make restart` are for wt-monitor only.

Unlike wt-monitor, which is installed as a binary, the Office runs from the repository folder. If you move the folder, run `make office-install` again from the new place. If you switch branches, it uses that branch's code.

### Shortcut in the Ubuntu dock

Opens the Office in its own Chrome window, with the wt-monitor token, starting both services if they are stopped. It needs both services installed (`make install` and `make office-install`) and `curl`. Run from the repository folder:

```bash
mkdir -p ~/.local/bin ~/.local/share/applications ~/.local/share/icons
cp contrib/wt-office.png ~/.local/share/icons/

cat > ~/.local/bin/wt-office-open <<'EOF'
#!/bin/sh
systemctl --user start wt-monitor.service wt-office.service
i=0
until curl -s -o /dev/null http://127.0.0.1:8770/ || [ $i -ge 20 ]; do i=$((i+1)); sleep 0.5; done
exec google-chrome --profile-directory=Default \
  --app="http://127.0.0.1:8770/#monitor=$("$HOME/.local/bin/wt-monitor" --print-token)"
EOF
chmod +x ~/.local/bin/wt-office-open

cat > ~/.local/share/applications/wt-office.desktop <<EOF
[Desktop Entry]
Type=Application
Name=Escritório
Exec=$HOME/.local/bin/wt-office-open
Icon=$HOME/.local/share/icons/wt-office.png
Terminal=false
Categories=Development;
StartupWMClass=chrome-127.0.0.1__-Default
EOF
```

Then search for **Escritório** in the applications, right-click it and choose *Pin to Dash*.

- **Chrome profile:** to use another one, change `Default` in both files. In `StartupWMClass`, spaces become `_`: `Profile 8` is `chrome-127.0.0.1__-Profile_8`.
- **Other port:** change `8770` in `wt-office-open`.

## The screens

The button at the top, **wt-monitor | Escritório**, switches between the two dashboards and appears in both. They are independent: if the other one is off, a message says how to start it.

- **Escritório (office):** each agent sits in the room of its stage. Whoever asked a question waits by your desk with an orange dot; whoever finished replying stays there with a grey dot for 6 hours. Click someone to read the conversation.
- **Conversations:** listed on the left by repository, with the account of each one. Search accepts title, branch and card id.
- **Código (code):** files changed in the conversation's worktree against the main branch, committed or not. You can switch worktrees at the top and open one in your IDE.
- **Board:** cards the agents read or changed, and the list of what they did.
- **Terminais (terminals):** the same ones as wt-monitor, 1, 2 or 4 side by side.
- **Máquina (machine):** CPU, queue, memory and processes per worktree, priority, focus, memory limits, finished tasks and alerts.
- **Nova tarefa (new task):** opens a terminal in the chosen folder and starts Claude with that folder's account. Without the token, it builds the command for you to paste.

### Talking to an agent

The bottom of a conversation depends on its situation:

| Situation | What you get |
|---|---|
| Open in one of the panel's terminals | A field to write to the agent |
| Waiting for a choice or permission | A button that goes to its terminal |
| Closed | **Retomar aqui** (resume here): same history, same account |
| Open in another terminal | A notice. Close it there with `/exit` to resume it here |

![Terminals](img/office-terminals.png)

![Machine](img/office-machine.png)

![Code](img/office-code.png)

### ClickUp and other boards

Each project's orchestrator takes care of its cards, with the connection it already has. The Office asks for no token and never contacts the board: it recognises, in the conversations, calls to MCP tools (ClickUp, Linear, Jira, Trello, Asana) and to ClickUp HTTP bridges with `/po/tasks/<id>/<action>` routes. So the status shown is the last one an agent saw or wrote, and changes people make directly on the board do not appear.

![Board](img/office-board.png)

### Which room an agent appears in

It depends on the agent name (`subagent_type`): `review`/`revis` goes to Revisão (review); `qa`/`test` to QA; `product`, `plan`, `spec` and similar to Planejamento (planning); `deploy`/`release` to Entrega (delivery); the others to Implementação (implementation).

## Configuration

| Option | Variable | Default | Meaning |
|---|---|---|---|
| `--port` | `WT_OFFICE_PORT` | `8770` | Port |
| `--bind` | `WT_OFFICE_BIND` | `127.0.0.1` | Address. Outside loopback the token is mandatory |
| `--home` | `WT_OFFICE_HOME` | your home | Where to look for `.claude` and `.claude-*` (separate with `:` in the variable) |
| `--days` | `WT_OFFICE_DAYS` | `14` | Maximum age of conversations |
| `--accounts-file` | `WT_ACCOUNTS_FILE` | `~/.config/wt-monitor/accounts` | Account map |
| `--monitor-port` | `WT_PORT` | `8765` | wt-monitor port, for the switch button |
| `--token-file` | `WT_OFFICE_TOKEN_FILE` | `~/.config/wt-monitor/office-token` | Token, created on first use |
| `--require-token` | | off | Require the token on loopback too |

## On a VPS or in a container

The Office has to run on the machine where the agents run, because it reads conversations and repositories from disk.

**VPS:** the safest way is to keep it on loopback and open a tunnel, with the same port on both sides:

```bash
ssh -L 8770:127.0.0.1:8770 user@server
```

To use terminals and the editor through the tunnel, wt-monitor must be running on the server too. For the button that leads to it, add `-L 8765:127.0.0.1:8765`.

**Container:** shows conversations, code and board; the Terminais and Máquina tabs are unavailable, because wt-monitor only answers on its own machine. Mount everything at the same path, read-only. Mount only the `projects` folder of each account, because the Claude credential sits next to it.

```bash
docker build -t wt-office office
mkdir -p ~/.config/wt-monitor/office
docker run -d --name wt-office --user "$(id -u):$(id -g)" \
  -p 127.0.0.1:8770:8770 \
  -e WT_OFFICE_HOME="$HOME" -e WT_ACCOUNTS_FILE=/accounts \
  -v ~/.config/wt-monitor/office:/data \
  -v ~/.config/wt-monitor/accounts:/accounts:ro \
  -v ~/dev:"$HOME/dev":ro \
  -v ~/.claude-acme/projects:"$HOME/.claude-acme/projects":ro \
  -v ~/.claude-personal/projects:"$HOME/.claude-personal/projects":ro \
  wt-office
echo "http://127.0.0.1:8770/#token=$(cat ~/.config/wt-monitor/office/office-token)"
```

The `accounts` file must exist first; without it, drop the two parts that mention it. To expose it to the internet, put an HTTPS proxy in front: the service speaks plain HTTP.

## Limitations

- The Claude Code conversation format is undocumented. Status is inferred and may break after an update.
- In a container, permission requests do not show as waiting for you; only questions do.
- The Arena and the light theme of wt-monitor were left out.
- An agent that has written nothing for 15 minutes stops counting as working, even if a long command is still running.
- Passwords and keys in known formats are hidden in conversations, and files such as `.env` and `*.pem` never have their content shown. This is an extra safety net, not a guarantee.
