"""Lê as transcrições do Claude Code (`~/.claude*/projects`) de forma incremental e monta o estado.

O formato das transcrições não é documentado: tudo aqui é heurística e tolera campo ausente.
Nada é escrito nas pastas do Claude.
"""

import json
import os
import re
import threading
import time
from collections import deque
from datetime import datetime
from pathlib import Path

from . import board

MAX_EVENTS = 400          # por sessão principal e por agente
MAX_TEXT = 6000
MAX_LINE = 8_000_000
WORK_TTL = 15 * 60        # sem escrita por mais que isso, não consideramos "trabalhando"
ASK_TTL = 24 * 3600       # pergunta aberta há mais que isso é sessão abandonada
REPLY_TTL = 6 * 3600      # por quanto tempo "respondeu" ainda pede a sua atenção

SECRET = re.compile(
    r"(?i)(bearer\s+|authorization:\s*|(?:api[_-]?key|token|secret|password|passwd|senha)[\"']?\s*[=:]\s*[\"']?)"
    r"([^\s\"'$&|;]{6,})")
SECRET_RAW = re.compile(r"\b(pk_\d+_\w{8,}|sk-[\w-]{12,}|gh[pousr]_\w{16,}|github_pat_\w{16,}|xox[abp]-[\w-]{10,})")
TAGS = re.compile(r"<(system-reminder|local-command-caveat|artifact-content-authored-by-others)\b[^>]*?"
                  r"(?:/>|>.*?</\1>)", re.S)


def redact(s):
    """Esconde credenciais óbvias. É uma rede de proteção, não uma garantia."""
    return SECRET_RAW.sub("•••", SECRET.sub(r"\1•••", s))


def clean(s, n=MAX_TEXT):
    s = redact(s.strip())
    return s if len(s) <= n else s[:n] + "…"


def one_line(s, n=140):
    s = redact(" ".join(str(s).split()))
    return s if len(s) <= n else s[:n - 1] + "…"


def epoch(ts):
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()
    except (ValueError, AttributeError):
        return None


def text_of(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(c["text"] for c in content if isinstance(c, dict) and isinstance(c.get("text"), str))
    return ""


def role_of(agent_type):
    """Papel (define a sala e o personagem) a partir do nome do agente, que cada projeto escolhe."""
    t = (agent_type or "").lower()
    for role, keys in (("revisor", ("review", "revis", "critic", "audit")), ("qa", ("qa", "test")),
                       ("po", ("product", "-po", "plan", "architect", "arquitet", "spec", "explore", "research",
                               "coach", "orchestr", "orquestr", "fetch", "guide")),
                       ("frontend", ("front", "mobile", "ui", "design")), ("dados", ("data", "dados", "analyst")),
                       ("entrega", ("deploy", "release", "devops", "stage"))):
        if t == "po" and role == "po" or any(k in t for k in keys):
            return role
    return "backend"


STAGE = {"po": "plan", "backend": "impl", "frontend": "impl", "dados": "impl", "revisor": "rev", "qa": "qa",
         "entrega": "fim"}


def tool_text(name, inp):
    inp = inp if isinstance(inp, dict) else {}
    path = inp.get("file_path") or inp.get("path") or ""
    base = os.path.basename(str(path))
    if name in ("Bash", "bash"):
        return one_line(inp.get("description") or inp.get("command") or "comando")
    if name in ("Edit", "MultiEdit", "NotebookEdit"):
        return "Editou " + base
    if name == "Write":
        return "Escreveu " + base
    if name == "Read":
        return "Leu " + base
    if name in ("Grep", "Glob"):
        return one_line("Buscou " + str(inp.get("pattern") or ""))
    if name == "Skill":
        return "Skill " + str(inp.get("skill") or "")
    if name in ("Agent", "Task"):
        return one_line(f"Chamou {inp.get('subagent_type') or 'agente'}: {inp.get('description') or ''}")
    if name == "SendMessage":
        return one_line("Mandou mensagem: " + str(inp.get("summary") or inp.get("message") or ""))
    if name.startswith("mcp__"):
        return name[5:].replace("__", " · ").replace("claude_ai_", "")
    return one_line(inp.get("description") or name)


class Log:
    """Uma transcrição (sessão principal ou subagente), lida do ponto em que paramos."""

    def __init__(self, path):
        self.path, self.pos, self.ino, self.mtime = path, 0, None, 0.0
        self.reset()

    def reset(self):
        self.events, self.board = deque(maxlen=MAX_EVENTS), deque(maxlen=MAX_EVENTS)
        self.seq, self.first, self.last = 0, None, None
        self.cwd0 = self.cwd = self.branch = self.title = self.model = self.stop = None
        self.custom_title, self.prs, self.cwds = None, {}, {}
        self.pending, self.ask, self.tool = {}, None, None
        self.first_prompt, self.cost = None, None

    def update(self):
        """Lê as linhas novas completas. Devolve True se algo mudou."""
        try:
            st = os.stat(self.path)
        except OSError:
            return False
        if self.ino != st.st_ino or st.st_size < self.pos:
            self.reset()
            self.pos, self.ino = 0, st.st_ino
        self.mtime = st.st_mtime
        if st.st_size == self.pos:
            return False
        before = self.pos
        with open(self.path, "rb") as f:
            f.seek(self.pos)
            for line in f:
                if not line.endswith(b"\n"):
                    break  # linha ainda sendo escrita
                self.pos += len(line)
                if len(line) > MAX_LINE:
                    continue
                try:
                    o = json.loads(line)
                except (ValueError, RecursionError):
                    continue
                if isinstance(o, dict):
                    try:
                        self.feed(o)
                    except (TypeError, AttributeError, KeyError, ValueError):
                        continue  # formato inesperado: perde a linha, não a sessão
        return self.pos != before

    def add(self, kind, text, ts, **extra):
        self.seq += 1
        e = {"n": self.seq, "ts": ts, "kind": kind, "text": text, **extra}
        self.events.append(e)
        return e

    def feed(self, o):
        t = o.get("type")
        if t == "ai-title":
            self.title = o.get("aiTitle") or self.title
        elif t == "custom-title":
            self.custom_title = o.get("customTitle") or self.custom_title
        elif t == "pr-link" and str(o.get("prUrl", "")).startswith("https://"):
            self.prs[o["prUrl"]] = {"n": o.get("prNumber"), "url": o["prUrl"], "ts": epoch(o.get("timestamp"))}
        elif t == "cost-state":
            self.cost = o.get("totalCostUSD")
        if t not in ("user", "assistant"):
            return
        ts = epoch(o.get("timestamp")) or self.last
        self.first, self.last = self.first or ts, ts
        if o.get("cwd"):
            self.cwd0, self.cwd = self.cwd0 or o["cwd"], o["cwd"]
            self.cwds[o["cwd"]] = ts
        self.branch = o.get("gitBranch") or self.branch
        msg = o.get("message") or {}
        (self._assistant if t == "assistant" else self._user)(o, msg, ts)

    def _assistant(self, o, msg, ts):
        self.model = msg.get("model") or self.model
        self.stop = msg.get("stop_reason") or self.stop
        content = msg.get("content")
        for c in content if isinstance(content, list) else []:
            if not isinstance(c, dict):
                continue
            if c.get("type") == "text" and c.get("text", "").strip():
                self.add("say", clean(c["text"]), ts)
            elif c.get("type") == "tool_use":
                self._tool(c, ts)

    def _tool(self, c, ts):
        name, inp, tid = c.get("name") or "", c.get("input") or {}, c.get("id")
        kind = "delegate" if name in ("Agent", "Task") else "ask" if name == "AskUserQuestion" else "tool"
        text = tool_text(name, inp)
        extra = {"tool": name}
        if kind == "ask":
            qs = [q for q in inp.get("questions") or [] if isinstance(q, dict)]
            text = "\n".join(clean(str(q.get("question") or ""), 600) for q in qs) or "Pergunta"
            extra["options"] = [clean(str(o.get("label") or ""), 120) for q in qs for o in q.get("options") or []
                                if isinstance(o, dict)]
            self.ask = {"id": tid, "text": text, "ts": ts, "options": extra["options"]}
        elif name in ("Bash", "bash"):
            extra["detail"] = clean(str(inp.get("command") or ""), 1500)
        elif name == "SendMessage":
            extra["detail"] = clean(str(inp.get("message") or inp.get("content") or ""), 1500)
        acts = board.from_tool(name, inp)
        if acts:
            text = one_line(f"{acts[-1]['provider']}: {acts[-1]['text']}" + (f" → {acts[-1]['status']}" if acts[-1]["status"] else ""))
        ev = self.add(kind, text, ts, **extra)
        for a in acts:
            a.update(ts=ts, ok=None)
            self.board.append(a)
        if acts:
            ev["board"] = True
        self.tool = text
        self.pending[tid] = (ev, acts)

    def _user(self, o, msg, ts):
        content = msg.get("content")
        results = [c for c in content if isinstance(c, dict) and c.get("type") == "tool_result"] \
            if isinstance(content, list) else []
        for c in results:
            self._result(c, ts)
        if results or o.get("isCompactSummary"):
            return
        origin = (o.get("origin") or {}).get("kind")
        text = TAGS.sub("", text_of(content)).strip()
        if o.get("isMeta") or origin not in (None, "human") or not text:
            if origin not in (None, "human"):
                self.stop = None  # um aviso acordou o agente: o turno recomeçou
            return
        m = re.match(r"<command-name>(.*?)</command-name>", text) or re.search(r"<command-name>(.*?)</command-name>", text)
        if m:
            args = re.search(r"<command-args>(.*?)</command-args>", text, re.S)
            text = (m[1] + " " + (args[1] if args else "")).strip()
            if text.split()[0] in ("/clear", "/model", "/config", "/login", "/usage", "/exit", "/compact", "/status"):
                return
        elif re.match(r"<(task-notification|local-command|bash-|command-)", text):
            return
        if text.startswith("[Request interrupted"):
            self.stop, self.ask, self.tool = "interrupted", None, None
            self.add("note", "Você interrompeu", ts)
            return
        self.stop, self.ask, self.tool = None, None, None
        self.first_prompt = self.first_prompt or one_line(text, 90)
        self.add("prompt", clean(text), ts)

    def _result(self, c, ts):
        ev, acts = self.pending.pop(c.get("tool_use_id"), (None, []))
        if ev is None:
            return
        ok = not c.get("is_error")
        if not ok:
            ev["error"] = True
        if ev["kind"] == "ask":
            self.ask = None
            m = re.findall(r'"=?"?([^"]+)"', text_of(c.get("content")))
            if ok and len(m) > 1:
                ev["answer"] = clean(" · ".join(m[1::2]), 600)
        if acts:
            text = text_of(c.get("content"))
            http = re.search(r"HTTP[ /%{]*[\d.]*\s*([45]\d\d)\b", text)
            for a in acts:
                a["ok"] = ok and not http
                if ok and a["via"] == "MCP":
                    for k, v in board.from_result(a["op"], text).items():
                        a[k] = a.get(k) or v


class Session:
    def __init__(self, account, path):
        self.account, self.id = account, path.stem
        self.main, self.dir = Log(path), path.with_suffix("") / "subagents"
        self.agents = {}   # id -> (Log, meta, mtime do meta)

    def update(self):
        changed = self.main.update()
        try:
            files = [e for e in os.scandir(self.dir) if e.name.startswith("agent-") and e.name.endswith(".jsonl")]
        except OSError:
            files = []
        for e in files:
            aid = e.name[6:-6]
            log, meta, mt = self.agents.get(aid) or (Log(Path(e.path)), {}, None)
            changed |= log.update()
            mp = e.path[:-6] + ".meta.json"
            try:
                m = os.stat(mp).st_mtime
                if m != mt:
                    with open(mp, encoding="utf-8") as f:
                        d = json.load(f)
                    meta, mt, changed = d if isinstance(d, dict) else {}, m, True
            except (OSError, ValueError):
                pass
            self.agents[aid] = (log, meta, mt)
        return changed

    def agent_view(self, aid, now):
        log, meta, _ = self.agents[aid]
        kind = str(meta.get("agentType") or "agente")
        done = bool(meta.get("finished") or meta.get("stoppedByUser")) or log.stop == "end_turn"
        working = not done and now - log.mtime < WORK_TTL
        role = role_of(kind)
        return {"id": aid, "type": kind, "role": role, "stage": STAGE[role], "desc": one_line(meta.get("description") or ""),
                "parent": meta.get("parentAgentId"), "model": log.model or meta.get("model"), "working": working,
                "tool": log.tool if working else None, "started": log.first, "updated": log.last}

    def view(self, now, live=None, tracked=False):
        """`live`: o que o próprio Claude registra sobre o processo desta conversa, se ela está aberta."""
        m = self.main
        agents = sorted((self.agent_view(a, now) for a in self.agents), key=lambda a: a["started"] or 0)
        live_sub = [a for a in agents if a["working"]]
        age = now - m.mtime
        if m.ask and age < ASK_TTL:
            status = "waiting"
        elif live_sub or (m.stop not in ("end_turn", "stop_sequence", "interrupted") and age < WORK_TTL):
            status = "working"
        elif m.stop in ("end_turn", "stop_sequence") and age < REPLY_TTL:
            status = "replied"
        else:
            status = "idle"
        ask = m.ask if status == "waiting" else None
        if live:
            if live["status"] == "waiting":  # inclui pedidos de permissão, que a transcrição não mostra
                status = "waiting"
                ask = m.ask or {"text": "Precisa de uma resposta sua no terminal.", "options": [], "ts": None}
            elif live["status"] == "busy":
                status, ask = "working", None
            elif live["status"] == "idle":
                status, ask = "working" if live_sub else "replied" if age < REPLY_TTL else "idle", None
        elif tracked and status == "waiting":
            status, ask = "idle", None  # a pergunta ficou aberta, mas o Claude já foi fechado
        acts = self.board()
        cards = []
        for a in reversed(acts):
            if a["card"] and a["card"] not in cards:
                cards.append(a["card"])
        return {"id": self.id, "account": self.account, "title": m.custom_title or m.title or m.first_prompt or "Sem título",
                "status": status, "ask": ask, "live": live, "home": m.cwd0, "tool": m.tool if status == "working" else None,
                "cwd": m.cwd, "branch": m.branch if m.branch != "HEAD" else None, "model": m.model, "cost": m.cost,
                "started": m.first, "updated": max([m.last or 0] + [a["updated"] or 0 for a in agents]),
                "agents": agents, "prs": sorted(m.prs.values(), key=lambda p: p["ts"] or 0),
                "cards": cards[:12], "boardWrites": sum(a["write"] for a in acts), "rev": self.rev()}

    def rev(self):
        return self.main.pos + sum(l.pos for l, _, _ in self.agents.values())

    def board(self):
        out = [{**a, "who": "orquestrador", "session": self.id} for a in self.main.board]
        for aid, (log, meta, _) in self.agents.items():
            out += [{**a, "who": str(meta.get("agentType") or "agente"), "session": self.id} for a in log.board]
        return sorted(out, key=lambda a: a["ts"] or 0)

    def cwds(self):
        out = dict(self.main.cwds)
        for log, _, _ in self.agents.values():
            for k, v in log.cwds.items():
                out[k] = max(out.get(k) or 0, v or 0)
        return out


def open_sessions(accounts):
    """Conversas abertas agora, pelos registros `sessions/<pid>.json` do Claude Code: {id: {status, leader}}.

    `leader` é o líder da sessão do terminal: igual ao pid do terminal do wt-monitor quando aberta por ele.
    Os arquivos `.key` da mesma pasta são credenciais e não são lidos.
    """
    live, tracked = {}, set()
    for name, root in accounts.items():
        folder = root / "sessions"
        if not folder.is_dir():
            continue
        tracked.add(name)
        for f in folder.glob("*.json"):
            try:
                d = json.loads(f.read_text(encoding="utf-8"))
                stat = Path(f"/proc/{int(d['pid'])}/stat").read_text().rpartition(")")[2].split()
                if str(d.get("procStart") or stat[19]) == stat[19]:  # o pid não foi reaproveitado
                    live[d["sessionId"]] = {"status": d.get("status"), "leader": int(stat[3])}
            except (OSError, ValueError, KeyError, TypeError, IndexError):
                continue
    return live, tracked


class Store:
    """Todas as sessões recentes, de todas as contas."""

    def __init__(self, homes, days=14):
        self.homes, self.days = homes, days
        self.sessions, self.version, self.lock = {}, 0, threading.RLock()
        self.ready = False
        self.live, self.tracked = {}, set()

    def accounts(self):
        """Pastas `.claude` e `.claude-*` que têm transcrições: uma por conta."""
        out = {}
        for h in self.homes:
            for p in sorted(Path(h).glob(".claude*")):
                if (p.name == ".claude" or p.name.startswith(".claude-")) and (p / "projects").is_dir():
                    out[p.name[8:] or "default"] = p
        return out

    def scan(self):
        now, changed, files = time.time(), False, []
        for account, root in self.accounts().items():
            for path in (root / "projects").glob("*/*.jsonl"):
                key = (account, path.parent.name, path.stem)
                try:
                    mtime = path.stat().st_mtime
                except OSError:
                    continue
                if key in self.sessions or now - mtime <= self.days * 86400:
                    files.append((mtime, key, path))
        # As mais recentes primeiro: na carga inicial, o que importa aparece logo.
        for _, key, path in sorted(files, key=lambda f: -f[0]):
            s = self.sessions.get(key) or Session(key[0], path)
            with self.lock:
                new = s.update()
                self.sessions[key] = s
            changed |= new
            if new and not self.ready:
                self.version += 1
        for key in [k for k, s in self.sessions.items() if not s.main.path.exists()]:
            with self.lock:
                del self.sessions[key]
            changed = True
        live, tracked = open_sessions(self.accounts())
        changed |= live != self.live
        self.live, self.tracked = live, tracked
        self.ready = True
        if changed:
            self.version += 1

    def run(self, every=1.5):
        while True:
            try:
                self.scan()
            except OSError:
                pass
            time.sleep(every)

    def get(self, sid):
        return next((s for s in self.sessions.values() if s.id == sid), None)
