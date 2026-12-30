import http.client
import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

from office import accounts, board, demo, proxy, repos
from office.server import App, load_token, serve
from office.transcripts import Log, Store, open_sessions, redact

SH = Path(__file__).parents[1] / "claude-accounts.sh"


def line(type_, content, **extra):
    return json.dumps({"type": type_, "timestamp": "2026-01-02T03:04:05Z", "cwd": "/x", "message": {"content": content}, **extra}) + "\n"


class Demo(unittest.TestCase):
    """O estado completo, a partir das transcrições e dos repositórios fictícios."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.home = Path(cls.tmp.name).resolve()
        demo.build(cls.home)
        cls.store = Store([cls.home])
        cls.store.scan()
        cls.app = App(cls.store, 0, None, cls.home / ".config/wt-monitor/accounts")
        cls.srv = serve(cls.app, "127.0.0.1")
        cls.app.port = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.state = cls.app.state()
        cls.by = {s["title"]: s for s in cls.state["sessions"]}

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()
        cls.tmp.cleanup()

    def get(self, path, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.app.port, timeout=10)
        c.request("GET", path, headers=headers or {})
        r = c.getresponse()
        body = r.read()
        c.close()
        return r.status, body

    def q(self, **kw):
        return lambda k: kw.get(k)

    def test_status(self):
        self.assertEqual({t: s["status"] for t, s in self.by.items()}, {
            "Paginação na lista de pedidos": "working", "Exportar faturas em CSV": "working",
            "Login com código de acesso": "waiting", "Corrigir fuso horário nos relatórios": "working",
            "Comparar duas versões do modelo": "working", "Página de contato": "replied", "Ajustar cores do tema": "idle"})
        self.assertEqual(self.by["Login com código de acesso"]["ask"]["options"], ["E-mail", "SMS"])
        self.assertEqual([a["stage"] for a in self.by["Exportar faturas em CSV"]["agents"]], ["rev"])

    def test_contas_por_projeto(self):
        site = next(p for p in self.state["projects"] if p["name"] == "pessoal/site")
        self.assertEqual((site["expected"], sorted(site["accounts"])), ("pessoal", ["acme", "pessoal"]))
        self.assertEqual({p["name"]: p["expected"] for p in self.state["projects"]},
                         {"acme/api": "acme", "lab/modelos": "lab", "pessoal/site": "pessoal"})

    def test_estado_repetido_nao_e_reenviado(self):
        v = self.app.state()["version"]
        self.assertIn(self.app.state(v).get("same"), (True, None))
        self.assertNotIn("same", self.app.state("outra"))

    def test_board(self):
        cards = {c["id"]: c for c in self.app.board(str(self.home / "dev/acme/api"))["cards"]}
        self.assertEqual((cards["ac214demo"]["name"], cards["ac214demo"]["status"]), ("Paginação na lista de pedidos", "em desenvolvimento"))
        self.assertEqual(cards["ac209demo"]["status"], "em revisão")
        self.assertEqual(self.app.board(str(self.home / "dev/pessoal/site"))["acts"], [])

    def test_diff_do_worktree_da_conversa(self):
        sid = self.by["Paginação na lista de pedidos"]["id"]
        d = self.app.diff(self.q(session=sid))
        self.assertTrue(d["wt"].endswith("ac-214-paginacao"))
        self.assertEqual({f["path"]: f["uncommitted"] for f in d["files"]},
                         {"src/orders/list.ts": False, "src/orders/list.test.ts": False, "web/OrdersTable.tsx": True})
        f = self.app.file(self.q(session=sid, wt=d["wt"], path="web/OrdersTable.tsx"))
        self.assertIn("+      <Pager next={next}", f["text"])

    def test_caminho_fora_do_projeto_e_recusado(self):
        sid = self.by["Paginação na lista de pedidos"]["id"]
        wt = self.app.diff(self.q(session=sid))["wt"]
        self.assertIsNone(self.app.diff(self.q(session=sid, wt="/etc")))
        self.assertIsNone(self.app.file(self.q(session=sid, wt="/etc", path="passwd")))
        self.assertIsNone(self.app.file(self.q(session=sid, wt=wt, path="../../../../../etc/passwd")))

    def test_segredo_novo_nao_e_mostrado(self):
        wt = self.home / "dev/acme/api/.worktrees/ac-209-csv"
        (wt / ".env.local").write_text("CHAVE=abc\n")
        sid = self.by["Exportar faturas em CSV"]["id"]
        f = self.app.file(self.q(session=sid, wt=str(wt), path=".env.local"))
        self.assertEqual(f, {"hidden": True, "text": ""})

    def test_http(self):
        self.assertEqual(self.get("/")[0], 200)
        self.assertEqual(self.get("/api/state")[0], 200)
        self.assertEqual(self.get("/api/state", {"Host": "mal.example"})[0], 403)
        self.assertEqual(self.get("/../server.py")[0], 404)
        self.assertEqual(self.get("/api/chat?session=nada")[0], 404)

    def test_ponte_so_repassa_rotas_da_lista(self):
        for metodo, rota, vale in (("GET", "/api", True), ("POST", "/api/control/focus", True), ("DELETE", "/api/terminals/3", True),
                                   ("POST", "/event", False), ("DELETE", "/api/open", False), ("GET", "/api/terminals/../x", False)):
            self.assertEqual(proxy.permitted(metodo, rota), vale, rota)
        self.app.monitor_port = 1
        self.assertEqual(self.get("/mon/api")[0], 502)
        self.assertEqual(self.get("/mon/api", {"Host": "mal.example"})[0], 403)

    def test_monitor_ligado_e_desligado(self):
        self.app.monitor_port = self.app.port
        self.assertTrue(json.loads(self.get("/api/monitor")[1])["up"])
        self.app.monitor_port = 1
        self.assertFalse(json.loads(self.get("/api/monitor")[1])["up"])

    def test_http_com_token(self):
        app = App(self.store, 0, load_token(self.home / "tok"))
        srv = serve(app, "127.0.0.1")
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        try:
            for token, code in ((None, 401), ("errado", 401), (app.token, 200)):
                c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=10)
                c.request("GET", "/api/state", headers={"Authorization": "Bearer " + token} if token else {})
                self.assertEqual(c.getresponse().status, code)
                c.close()
        finally:
            srv.shutdown()
            srv.server_close()
        self.assertEqual(os.stat(self.home / "tok").st_mode & 0o777, 0o600)


class Unidades(unittest.TestCase):
    def test_board_bridge(self):
        cmd = 'ID=abc1234; curl -s $B/tasks/$ID; curl -s -X POST "$B/po/tasks/$ID/agent-claim" -d "{}"'
        a, = board.from_tool("Bash", {"command": cmd})
        self.assertEqual((a["card"], a["status"], a["write"]), ("abc1234", "implementando", True))
        self.assertEqual(board.from_tool("Bash", {"command": "ls docs/po/tasks/abc1234"}), [])
        doc = "cat > t.sh <<'E'\ncurl -X POST $B/po/tasks/abc1234/agent-done\nE\ncurl -s -X POST $B/po/tasks/def5678/agent-claim"
        self.assertEqual([x["card"] for x in board.from_tool("Bash", {"command": doc})], ["def5678"])
        self.assertIsNone(board.from_tool("Bash", {"command": "curl $B/po/tasks/$X"})[0]["card"])

    def test_board_mcp(self):
        a, = board.from_tool("mcp__claude_ai_ClickUp__clickup_update_task", {"task_id": "abc1234", "status": "feito"})
        self.assertEqual((a["provider"], a["status"], a["write"]), ("ClickUp", "feito", True))
        self.assertFalse(board.from_tool("mcp__claude_ai_ClickUp__clickup_get_task", {"task_id": "abc1234"})[0]["write"])
        self.assertEqual(board.from_tool("mcp__outro__get_task", {}), [])

    def test_leitura_incremental(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "s.jsonl"
            whole, part = line("user", "oi"), line("user", "tudo bem?")
            p.write_text(whole + part[:20])
            log = Log(p)
            self.assertTrue(log.update())
            self.assertEqual([e["text"] for e in log.events], ["oi"])
            with open(p, "a") as f:
                f.write(part[20:] + "isto não é json\n" + line("assistant", None) + line("user", 7))
            log.update()
            self.assertEqual([e["text"] for e in log.events], ["oi", "tudo bem?"])
            self.assertFalse(log.update())
            p.write_text(line("user", "novo"))  # arquivo reescrito, menor
            log.update()
            self.assertEqual([e["text"] for e in log.events], ["novo"])

    def test_avisos_do_sistema_nao_viram_pedido(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "s.jsonl"
            p.write_text(line("user", "aviso", origin={"kind": "task-notification"}) + line("user", "meta", isMeta=True)
                         + line("user", "<system-reminder>x</system-reminder>") + line("user", "<system-reminder>x</system-reminder>real"))
            log = Log(p)
            log.update()
            self.assertEqual([e["text"] for e in log.events], ["real"])

    @unittest.skipUnless(sys.platform.startswith("linux"), "open_sessions lê /proc; o Office ainda é Linux-only")
    def test_conversa_aberta_agora(self):
        with tempfile.TemporaryDirectory() as d:
            reg = Path(d) / "sessions"
            reg.mkdir()
            eu = {"pid": os.getpid(), "sessionId": "viva", "status": "waiting"}
            (reg / "1.json").write_text(json.dumps(eu))
            (reg / "2.json").write_text(json.dumps({**eu, "sessionId": "pid-reusado", "procStart": "1"}))
            (reg / "3.json").write_text(json.dumps({**eu, "sessionId": "morta", "pid": 2 ** 22 + 5}))
            (reg / "4.json").write_text("{")
            live, tracked = open_sessions({"x": Path(d), "sem": Path(d) / "nada"})
        self.assertEqual((live, tracked), ({"viva": {"status": "waiting", "leader": os.getsid(0)}}, {"x"}))

    def test_redact(self):
        for s in ("Authorization: Bearer abcdef123456", "API_KEY=abcdef123456", "pk_123_ABCDEFGHIJ", "password: 'hunter2hunter2'"):
            self.assertIn("•••", redact(s))
        self.assertEqual(redact("ls -la src"), "ls -la src")

    def test_projeto_de_worktree_removido(self):
        self.assertEqual(repos.project_of("/nao/existe/repo/.claude/worktrees/x/src"), "/nao/existe/repo")

    def test_mapa_de_contas_igual_no_shell_e_no_python(self):
        with tempfile.TemporaryDirectory() as d:
            home = Path(d).resolve()
            conf = home / "accounts"
            conf.write_text("# comentário\n~/dev/acme = acme\n~/dev/acme/site/ = pessoal\n~/dev/oss=default\nlixo\n~/x = a b\n")
            (home / "bin").mkdir()
            fake = home / "bin/claude"
            fake.write_text('#!/bin/sh\necho "${CLAUDE_CONFIG_DIR-nenhuma} $*"\n')
            fake.chmod(0o755)
            rules = accounts.load(conf, home)
            casos = {"dev/acme": "acme", "dev/acme/api/src": "acme", "dev/acme/site": "pessoal", "dev/acme-2": None, "dev/oss/a": "default", "x": None}
            for pasta, conta in casos.items():
                cwd = home / pasta
                cwd.mkdir(parents=True, exist_ok=True)
                self.assertEqual(accounts.expected(rules, str(cwd)), conta, pasta)
                alvo = {None: "/antes", "default": "nenhuma"}.get(conta, f"{home}/.claude-{conta}")
                for sh in ("bash", "zsh"):
                    if subprocess.run(["which", sh], capture_output=True).returncode:
                        continue
                    r = subprocess.run([sh, "-c", f'. "{SH}"; claude "a b" c'], cwd=cwd, capture_output=True, text=True,
                                       env={"HOME": str(home), "PATH": f"{home}/bin:{os.environ['PATH']}", "WT_ACCOUNTS_FILE": str(conf),
                                            "CLAUDE_CONFIG_DIR": "/antes"})
                    self.assertEqual(r.stdout, f"{alvo} a b c\n", (sh, pasta, r.stderr))


if __name__ == "__main__":
    unittest.main()
