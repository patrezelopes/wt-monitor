# One Claude account per repository

> 🇧🇷 [Leia em português](accounts.pt-BR.md)

Company account in one repository, personal account in another? Each folder uses its own Claude Code account, with no logging out and back in, and a single screen shows the conversations of all of them.

![Accounts per folder](img/office-accounts.png)

## How it works

Claude Code keeps its login, settings and conversations in one folder, chosen by the `CLAUDE_CONFIG_DIR` variable. With one folder per account, they coexist on the same machine:

| Account | Folder |
|---|---|
| `default` | `~/.claude` |
| `acme` | `~/.claude-acme` |
| `personal` | `~/.claude-personal` |

## Set it up

**1. Say which account each folder uses**, in `~/.config/wt-monitor/accounts`:

```
# folder = account
~/dev/acme = acme
~/dev/personal = personal
~/dev/acme/site = personal
~/dev/oss = default
```

A rule covers subfolders and the most specific folder wins: `~/dev/acme/site` uses `personal`, the rest of `~/dev/acme` uses `acme`. Account names accept letters, digits, `.`, `_` and `-`.

**2. Turn on switching in the terminal** by adding this to `~/.bashrc` (or `~/.zshrc`):

```bash
source ~/path/to/wt-monitor/office/claude-accounts.sh
```

Open a new terminal. From then on, `claude` picks the account from the folder you are in. Outside the map, nothing changes.

**3. Log in to each account once:**

```bash
cd ~/dev/acme && claude auth login
cd ~/dev/personal && claude auth login
```

**4. Check it:**

```bash
cd ~/dev/acme
claude_account        # acme
claude auth status    # the account you are logged in to
```

In the [Office](office.md), **Contas por pasta** shows the map and the accounts really used. Folders with conversations opened in a different account from the one in the map are shown in orange.

## Good to know

- **Worktrees outside the repository** (in `/tmp`, for example) need their own line in the map. Inside the repository they are already covered.
- **Other programs:** switching is a shell function. An editor or script that runs `claude` directly has to set `CLAUDE_CONFIG_DIR` itself.
- **Settings are per account:** global skills, rules and hooks in `~/.claude` do not appear in the others. `make hooks` installs the wt-monitor hook in all of them.
- **Already switching accounts in your `.bashrc`?** Keep only one. Inside mapped folders, this function wins over a variable that is already set.
- **Old conversations** stay in the account they were opened in.
