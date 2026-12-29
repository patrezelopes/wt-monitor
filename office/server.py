"""Servidor HTTP do Escritório. As rotas próprias só leem; `/mon/*` repassa ao wt-monitor (veja proxy.py)."""

import hmac
import json
import os
import re
import secrets
import socket
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from . import accounts, demo, proxy, repos

WEB = Path(__file__).parent / "web"
XTERM = Path(__file__).parents[1] / "vendor" / "xterm"
STATIC = {"/": ("index.html", "text/html; charset=utf-8"), "/app.js": ("app.js", "text/javascript; charset=utf-8"),
          "/app.css": ("app.css", "text/css; charset=utf-8"), "/mapa.png": ("mapa.png", "image/png"),
          "/gente.png": ("gente.png", "image/png"), "/monitor.js": ("monitor.js", "text/javascript; charset=utf-8"),
          "/xterm.js": (XTERM / "xterm.js", "text/javascript; charset=utf-8"),
          "/addon-fit.js": (XTERM / "addon-fit.js", "text/javascript; charset=utf-8"),
          "/xterm.css": (XTERM / "xterm.css", "text/css; charset=utf-8")}
CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; " \
      "base-uri 'none'; form-action 'none'; frame-ancestors 'none'"


def load_token(path):
    """Lê o segredo de acesso, criando-o (0600) no primeiro uso."""
    path = Path(path)
    try:
        tok = path.read_text().strip()
        if tok:
            return tok
    except FileNotFoundError:
        pass
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    tok = secrets.token_hex(32)
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        f.write(tok + "\n")
    return tok


class App:
    def __init__(self, store, port, token=None, accounts_file=None, monitor_port=8765):
        self.monitor_port = monitor_port
        self.demo = None  # pasta dos dados fictícios, no modo demo
        self.store, self.port, self.token, self.accounts_file = store, port, token, accounts_file
        self._projects = {}

    def project(self, session):
        # O projeto é onde a sessão nasceu: subpastas e worktrees visitados não mudam a conversa de lugar.
        cwd = session.main.cwd0
        if cwd not in self._projects:
            self._projects[cwd] = repos.project_of(cwd)
        return self._projects[cwd]

    def state(self, known=None):
        # O status também muda com o passar do tempo, por isso o relógio entra na versão.
        version = f"{self.store.version}.{int(time.time() / 15)}"
        if known == version:
            return {"same": True}
        now, homes = time.time(), [str(h) for h in self.store.homes]
        rules = accounts.load(self.accounts_file, homes[0]) if self.accounts_file else []
        with self.store.lock:
            items = [(s, s.view(now, self.store.live.get(s.id), s.account in self.store.tracked))
                     for s in self.store.sessions.values() if s.main.first]
        projects = {}
        for s, v in items:
            path = self.project(s)
            v["project"], v["expected"] = path, accounts.expected(rules, path)
            p = projects.setdefault(path, {"path": path, "accounts": {}, "updated": 0,
                                           "expected": v["expected"]})
            p["accounts"][v["account"]] = max(p["accounts"].get(v["account"], 0), v["updated"])
            p["updated"] = max(p["updated"], v["updated"])
        for path, p in projects.items():
            home = next((h for h in homes if path and path.startswith(h + "/")), None)
            p["label"] = "~" + path[len(home):] if home else path
            tail = "/".join(Path(path).parts[-2:])
            nested = home and path.count("/") - home.count("/") > 2
            p["name"] = tail if nested and len(tail) <= 32 else Path(path).name or path
            p["accounts"] = sorted(p["accounts"], key=p["accounts"].get, reverse=True)
        return {"version": version, "now": now, "mapped": bool(rules), "ready": self.store.ready, "days": self.store.days,
                "accounts": [{"name": n, "dir": d.name} for n, d in self.store.accounts().items()],
                "projects": sorted(projects.values(), key=lambda p: -p["updated"]),
                "sessions": sorted((v for _, v in items), key=lambda v: -v["updated"])}

    def monitor(self):
        """O painel wt-monitor está no ar? Só testa a porta, nesta máquina."""
        if self.demo:
            return {"port": self.monitor_port, "up": True}
        try:
            socket.create_connection(("127.0.0.1", self.monitor_port), 1).close()
            up = True
        except OSError:
            up = False
        return {"port": self.monitor_port, "up": up}

    def chat(self, sid, agent):
        s = self.store.get(sid)
        if not s or agent and agent not in s.agents:
            return None
        with self.store.lock:
            log = s.agents[agent][0] if agent else s.main
            return {"id": sid, "agent": agent, "events": list(log.events), "dropped": log.seq - len(log.events)}

    def board(self, project):
        acts = []
        with self.store.lock:
            for s in self.store.sessions.values():
                if s.main.first and (not project or self.project(s) == project):
                    acts += [{**a, "project": self.project(s)} for a in s.board()]
        acts.sort(key=lambda a: a["ts"] or 0)
        cards = {}
        for a in acts:
            if not a["card"]:
                continue
            c = cards.setdefault(a["card"], {"id": a["card"], "name": None, "status": None, "statusTs": None, "url": None,
                                             "provider": a["provider"], "project": a["project"], "writes": 0, "session": None})
            c["name"], c["url"] = a.get("name") or c["name"], a.get("url") or c["url"]
            if a.get("status") and a["ok"] is not False:
                c["status"], c["statusTs"] = a["status"], a["ts"]
            c["writes"] += a["write"]
            c["ts"], c["session"] = a["ts"], a["session"]
        return {"cards": sorted(cards.values(), key=lambda c: -(c["ts"] or 0))[:200], "acts": acts[-300:][::-1]}

    def worktrees(self, sid):
        """Worktrees do projeto da sessão, o mais provável de ser o dela primeiro."""
        s = self.store.get(sid)
        if not s:
            return None
        with self.store.lock:
            seen, branch = s.cwds(), s.main.branch
        out, known = [], set()
        for project in {self.project(s)} | {repos.project_of(c) for c in seen if os.path.isdir(c)}:
            for w in repos.worktrees(project):
                if w["path"] in known:
                    continue
                known.add(w["path"])
                own = [t or 0 for c, t in seen.items() if c == w["path"] or c.startswith(w["path"] + "/")]
                w["main"] = w["path"] == project
                w["score"] = [0 if w["main"] else bool(own), w["branch"] == branch and branch is not None, max(own, default=0)]
                out.append(w)
        return sorted(out, key=lambda w: w["score"], reverse=True)

    def diff(self, q):
        wts = self.worktrees(q("session"))
        if wts is None:
            return None
        out = {"worktrees": [{k: w[k] for k in ("path", "branch", "main")} for w in wts]}
        if not wts:
            return {**out, "files": [], "total": 0}
        wt = q("wt") or wts[0]["path"]
        # O caminho pedido precisa ser um dos worktrees conhecidos: nunca vira leitura arbitrária.
        if wt not in [w["path"] for w in wts]:
            return None
        return {**out, "wt": wt, **repos.changes(wt)}

    def file(self, q):
        wts = self.worktrees(q("session")) or []
        wt, path = q("wt"), q("path")
        if wt not in [w["path"] for w in wts] or path not in [f["path"] for f in repos.changes(wt)["files"]]:
            return None
        return repos.file_diff(wt, path)


def handler(app):
    class H(BaseHTTPRequestHandler):
        server_version, sys_version, timeout = "wt-office", "", 20

        def log_message(self, *_):
            pass

        def send(self, code, body, ctype="application/json"):
            if not isinstance(body, bytes):
                body = json.dumps(body, ensure_ascii=False).encode("utf-8", "replace")
            self.send_response(code)
            for k, v in (("Content-Type", ctype), ("Content-Length", str(len(body))), ("Cache-Control", "no-store"),
                         ("Content-Security-Policy", CSP), ("X-Content-Type-Options", "nosniff"),
                         ("Referrer-Policy", "no-referrer")):
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def allowed(self):
            if app.token:
                got = self.headers.get("Authorization", "").removeprefix("Bearer ").encode()
                return hmac.compare_digest(got, app.token.encode())
            return True

        def good_host(self):
            # Sem token só atendemos em loopback, então exigimos o Host do próprio painel (DNS rebinding).
            return app.token or self.headers.get("Host") in (f"127.0.0.1:{app.port}", f"localhost:{app.port}")

        def relay(self, path):
            """Repassa uma rota permitida ao wt-monitor. O X-WT força preflight CORS: outro site não consegue postar."""
            if not self.allowed():
                return self.send(401, {"error": "token"})
            if not proxy.permitted(self.command, path):
                return self.send(404, {"error": "não encontrado"})
            if self.command != "GET" and self.headers.get("X-WT") != "1":
                return self.send(403, {"error": "x-wt"})
            size = self.headers.get("Content-Length") or "0"
            if not size.isdigit() or int(size) > proxy.MAX_BODY:
                self.close_connection = True
                return self.send(413, {"error": "tamanho"})
            body = self.rfile.read(int(size))
            if app.demo:
                status, ctype, out = demo.monitor(app.demo, self.command, path)
            else:
                status, ctype, out = proxy.call(app.monitor_port, self.command, path, self.headers, body)
            self.send(status, out, ctype)

        def do_POST(self):
            path = urlsplit(self.path).path
            if not self.good_host():
                return self.send(403, {"error": "host"})
            if not path.startswith("/mon/"):
                return self.send(404, {"error": "não encontrado"})
            self.relay(path[4:])

        do_DELETE = do_POST

        def do_GET(self):
            if not self.good_host():
                return self.send(403, {"error": "host"})
            url = urlsplit(self.path)
            term = re.fullmatch(r"/ws/term/(\d{1,9})", url.path)
            if term:
                self.close_connection = True
                if app.demo or not proxy.same_origin(self.headers):
                    return self.send(403, {"error": "origin"})
                if not proxy.tunnel(self.connection, app.monitor_port, term[1], self.headers):
                    self.send(502, {"error": "wt-monitor desligado"})
                return
            if url.path.startswith("/mon/"):
                return self.relay(url.path[4:])
            if url.path in STATIC:
                name, ctype = STATIC[url.path]
                try:
                    return self.send(200, (WEB / name).read_bytes(), ctype)
                except OSError:  # o xterm fica fora de office/ e não vai para o container
                    return self.send(404, {"error": "não encontrado"})
            if url.path == "/health":
                return self.send(200, {"ok": True, "ready": app.store.ready})
            if not self.allowed():
                return self.send(401, {"error": "token"})
            args = parse_qs(url.query)

            def q(k):
                return (args.get(k) or [None])[0]
            routes = {"/api/state": lambda: app.state(q("v")), "/api/chat": lambda: app.chat(q("session"), q("agent")),
                      "/api/board": lambda: app.board(q("project")), "/api/diff": lambda: app.diff(q),
                      "/api/file": lambda: app.file(q),
                      "/api/monitor": app.monitor}
            fn = routes.get(url.path)
            out = fn() if fn else None
            self.send(200, out) if out is not None else self.send(404, {"error": "não encontrado"})

        def handle(self):
            try:
                super().handle()
            except (BrokenPipeError, ConnectionResetError):
                pass

    return H


def serve(app, bind):
    srv = ThreadingHTTPServer((bind, app.port), handler(app))
    srv.daemon_threads = True
    return srv
