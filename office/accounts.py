"""Mapa pasta -> conta do Claude (`~/.config/wt-monitor/accounts`).

Uma linha por pasta: `~/dev/acme = acme`. A pasta mais específica vence. A conta `acme` usa
`~/.claude-acme`; `default` usa `~/.claude`. O mesmo arquivo é lido por `claude-accounts.sh`, que
troca a conta no terminal; aqui ele só serve para mostrar o mapa e apontar divergências.
"""

import re
from pathlib import Path

DEFAULT = "default"


def load(path, home):
    rules = []
    try:
        lines = Path(path).read_text(encoding="utf-8").splitlines()
    except (OSError, UnicodeDecodeError):
        return rules
    for line in lines:
        folder, sep, account = (x.strip() for x in line.partition("="))
        if not sep or folder.startswith("#") or not re.fullmatch(r"[\w.-]+", account):
            continue
        if folder == "~" or folder.startswith("~/"):
            folder = str(home) + folder[1:]
        if folder.startswith("/"):
            rules.append((folder.rstrip("/") or "/", account))
    return rules


def expected(rules, cwd):
    hits = [(len(f), a) for f, a in rules if cwd and (cwd == f or cwd.startswith(f.rstrip("/") + "/"))]
    return max(hits, key=lambda h: h[0])[1] if hits else None
