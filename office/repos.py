"""Projetos, worktrees e diffs, sempre pelo git e sempre em modo leitura."""

import os
import re
import subprocess
from pathlib import Path

MAX_DIFF = 600_000
MAX_NEW_FILE = 200_000
SENSITIVE = re.compile(r"(^|/)(\.env(\..+)?|.*\.(pem|key|p12|pfx)|id_(rsa|ed25519|ecdsa)|\.netrc|credentials(\.json)?)$")


def git(cwd, *args, ok=(0,)):
    """Roda git sem travas, sem hooks de leitura e sem programas externos definidos pelo repositório."""
    env = {**os.environ, "GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0", "LC_ALL": "C"}
    cmd = ["git", "-c", "core.fsmonitor=false", "-c", "core.quotepath=false", "-c", "safe.directory=*", *args]
    try:
        r = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, timeout=15)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.stdout.decode("utf-8", "replace") if r.returncode in ok else None


def project_of(cwd):
    """Pasta do repositório principal que contém `cwd` (worktrees apontam para ele). Sem git, a própria pasta."""
    if not cwd:
        return None
    p = Path(cwd)
    for d in (p, *p.parents):
        g = d / ".git"
        try:
            if g.is_dir():
                return str(d)
            if g.is_file():
                m = re.match(r"gitdir:\s*(.+?)/\.git/worktrees/", g.read_text(errors="replace"))
                return m[1] if m else str(d)
        except OSError:
            break
    # Worktree já removido: os caminhos usuais ficam dentro do repositório.
    m = re.match(r"(.+?)/(?:\.claude/worktrees|\.worktrees)/", str(p) + "/")
    return m[1] if m else str(p)


def worktrees(project):
    out, cur = [], {}
    for line in (git(project, "worktree", "list", "--porcelain") or "").splitlines() + [""]:
        if not line:
            if cur.get("path") and not cur.get("gone") and os.path.isdir(cur["path"]):
                out.append(cur)
            cur = {}
        elif line.startswith("worktree "):
            cur = {"path": line[9:], "branch": None}
        elif line.startswith("branch "):
            cur["branch"] = line[7:].removeprefix("refs/heads/")
        elif line.startswith(("prunable", "bare")):
            cur["gone"] = True
    return out


def base_of(wt):
    """(nome, commit) da base: a branch principal remota que está mais perto do HEAD."""
    refs = (git(wt, "for-each-ref", "--format=%(refname:short)", "refs/remotes/origin/develop", "refs/remotes/origin/main",
                "refs/remotes/origin/master") or "").split()
    if not refs:
        refs = (git(wt, "for-each-ref", "--format=%(refname:short)", "refs/heads/develop", "refs/heads/main",
                    "refs/heads/master") or "").split()
    best = None
    for r in refs:
        mb = (git(wt, "merge-base", "HEAD", r) or "").strip()
        n = (git(wt, "rev-list", "--count", f"{mb}..HEAD") or "").strip() if mb else ""
        if n.isdigit() and (best is None or int(n) < best[0]):
            best = (int(n), r, mb)
    return (best[1], best[2]) if best else ("HEAD", "HEAD")


DIFF = ("diff", "--no-ext-diff", "--no-textconv", "--no-color")


def changes(wt):
    """Arquivos alterados em relação à base: commits da branch, mudanças não commitadas e arquivos novos."""
    name, base = base_of(wt)
    files = {}
    parts = (git(wt, *DIFF, "--numstat", "-z", "--no-renames", base, "--") or "").split("\0")
    for part in parts:
        f = part.split("\t", 2)
        if len(f) == 3:
            files[f[2]] = {"path": f[2], "add": int(f[0]) if f[0].isdigit() else None,
                           "del": int(f[1]) if f[1].isdigit() else None, "state": "M"}
    parts = (git(wt, *DIFF, "--name-status", "-z", "--no-renames", base, "--") or "").split("\0")
    for st, path in zip(parts[::2], parts[1::2]):
        if path in files:
            files[path]["state"] = st[:1]
    for path in (git(wt, "ls-files", "--others", "--exclude-standard", "-z") or "").split("\0"):
        if path and path not in files:
            files[path] = {"path": path, "add": None, "del": None, "state": "?"}
    dirty = {l[3:] for l in (git(wt, "status", "--porcelain", "-z", "--no-renames") or "").split("\0") if len(l) > 3}
    for f in files.values():
        f["uncommitted"] = f["path"] in dirty or f["state"] == "?"
        try:
            f["mtime"] = os.lstat(os.path.join(wt, f["path"])).st_mtime
        except OSError:
            f["mtime"] = 0
    ordered = sorted(files.values(), key=lambda f: f["path"])
    return {"base": name, "files": ordered[:500], "total": len(ordered)}


def file_diff(wt, path):
    """Diff de um arquivo que consta em `changes`. Conteúdo de arquivo com cara de segredo não é mostrado."""
    if SENSITIVE.search(path):
        return {"hidden": True, "text": ""}
    _, base = base_of(wt)
    spec = ":(literal)" + path
    text = git(wt, *DIFF, "--no-renames", base, "--", spec) or ""
    if not text and git(wt, "ls-files", "--others", "--exclude-standard", "--", spec):
        full = os.path.join(wt, path)
        if os.path.islink(full) or not os.path.isfile(full):
            return {"text": "", "note": "Este item não é um arquivo comum."}
        with open(full, "rb") as f:
            raw = f.read(MAX_NEW_FILE + 1)
        if b"\0" in raw:
            return {"text": "", "note": "Arquivo binário."}
        lines = raw[:MAX_NEW_FILE].decode("utf-8", "replace").splitlines()
        text = f"@@ -0,0 +1,{len(lines)} @@ arquivo novo\n" + "\n".join("+" + l for l in lines)
        return {"text": text, "cut": len(raw) > MAX_NEW_FILE}
    if "\nBinary files " in text:
        return {"text": "", "note": "Arquivo binário."}
    return {"text": text[:MAX_DIFF], "cut": len(text) > MAX_DIFF}
