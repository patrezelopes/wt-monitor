"""Dados fictícios: uma home falsa com contas, repositórios git e transcrições, lida pelo código de verdade."""

import json
import os
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

CLICKUP = "mcp__claude_ai_ClickUp__clickup_"


def _git(cwd, *args):
    env = {**os.environ, "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_SYSTEM": "/dev/null",
           **{f"GIT_{w}_{k}": v for w in ("AUTHOR", "COMMITTER") for k, v in (("NAME", "Demo"), ("EMAIL", "demo@example.com"))}}
    subprocess.run(["git", "-c", "init.defaultBranch=main", "-c", "commit.gpgsign=false", *args], cwd=cwd, env=env, check=True,
                   capture_output=True)


def _write(root, files):
    for name, text in files.items():
        p = root / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)


def _repo(path, files):
    path.mkdir(parents=True)
    _git(path, "init", "-q")
    _write(path, files)
    _git(path, "add", "-A")
    _git(path, "commit", "-qm", "Estado inicial")
    _git(path, "update-ref", "refs/remotes/origin/main", "HEAD")


class _T:
    """Escreve uma transcrição. Cada item: (minutos atrás, tipo, ...)."""

    def __init__(self, path, cwd, branch, now):
        self.path, self.cwd, self.branch, self.now, self.lines, self.n = path, str(cwd), branch, now, [], 0

    def _line(self, ago, type_, message, **extra):
        ts = datetime.fromtimestamp(self.now - ago * 60, timezone.utc).isoformat().replace("+00:00", "Z")
        self.lines.append({"type": type_, "timestamp": ts, "cwd": self.cwd, "gitBranch": self.branch, "message": message, **extra})

    def user(self, ago, text):
        self._line(ago, "user", {"content": text}, origin={"kind": "human"})

    def say(self, ago, text, end=False):
        self._line(ago, "assistant", {"model": "claude-opus-5-6", "stop_reason": "end_turn" if end else "tool_use",
                                      "content": [{"type": "text", "text": text}]})

    def tool(self, ago, name, inp, result="ok"):
        self.n += 1
        tid = f"{self.path.stem}-{self.n}"
        self._line(ago, "assistant", {"model": "claude-opus-5-6", "stop_reason": "tool_use",
                                      "content": [{"type": "tool_use", "id": tid, "name": name, "input": inp}]})
        if result is not None:
            text = result if isinstance(result, str) else json.dumps(result, ensure_ascii=False)
            self._line(ago, "user", {"content": [{"type": "tool_result", "tool_use_id": tid, "content": text}]})

    def save(self, idle=0):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text("".join(json.dumps(l, ensure_ascii=False) + "\n" for l in self.lines))
        t = self.now - idle * 60
        os.utime(self.path, (t, t))


def build(home):
    """Cria tudo dentro de `home` (pasta vazia)."""
    home, now = Path(home), time.time()
    api, lab, site = home / "dev/acme/api", home / "dev/lab/modelos", home / "dev/pessoal/site"
    _repo(api, {
        "src/orders/list.ts": "export async function listOrders(req) {\n  const rows = await db.orders.findAll()\n  return { rows }\n}\n\n"
                              "export async function getOrder(req) {\n  return db.orders.findById(req.params.id)\n}\n",
        "web/OrdersTable.tsx": "export function OrdersTable() {\n  const { rows } = useOrders()\n  return (\n    <section>\n"
                               "      <Table rows={rows} />\n    </section>\n  )\n}\n",
        "src/invoices/csv.ts": "export function toCsv(rows) {\n  return rows.map((r) => r.join(\",\")).join(\"\\n\")\n}\n"})
    _repo(lab, {"eval/sample.py": "def load_sample(path):\n    return read(path)\n"})
    _repo(site, {"index.html": "<h1>Oi</h1>\n"})
    (home / ".config/wt-monitor").mkdir(parents=True)
    (home / ".config/wt-monitor/accounts").write_text("~/dev/acme = acme\n~/dev/lab = lab\n~/dev/pessoal = pessoal\n")

    def tree(repo, slug, branch):
        wt = repo / ".worktrees" / slug
        _git(repo, "worktree", "add", "-q", "-b", branch, str(wt))
        return wt

    def session(account, repo, name, title, cwd=None, branch="main"):
        path = home / f".claude-{account}/projects" / str(repo).replace("/", "-") / f"{name}.jsonl"
        t = _T(path, repo, branch, now)
        t.lines.append({"type": "ai-title", "aiTitle": title})

        def agent(aid, kind, desc, finished=False):
            a = _T(path.with_suffix("") / "subagents" / f"agent-{aid}.jsonl", cwd or repo, branch, now)
            a.path.parent.mkdir(parents=True, exist_ok=True)
            a.path.with_suffix(".meta.json").write_text(json.dumps({"agentType": kind, "description": desc, "finished": finished}))
            return a
        return t, agent

    def card(cid, name, status):
        return {"id": cid, "name": name, "status": status, "url": f"https://app.clickup.com/t/{cid}"}

    # 1. Dois agentes escrevendo código
    wt = tree(api, "ac-214-paginacao", "feature/ac-214-paginacao")
    _write(wt, {
        "src/orders/list.ts": "export async function listOrders(req) {\n  const limit = Math.min(req.query.limit ?? 50, 100)\n"
                              "  const rows = await db.orders.findAfter({\n    cursor: req.query.cursor,\n    take: limit + 1,\n  })\n"
                              "  const next = rows[limit]?.id ?? null\n  return { rows: rows.slice(0, limit), next }\n}\n\n"
                              "export async function getOrder(req) {\n  return db.orders.findById(req.params.id)\n}\n",
        "src/orders/list.test.ts": "test(\"respeita o limite de 100\", async () => {\n  const res = await listOrders({ query: { limit: 500 } })\n"
                                   "  expect(res.rows).toHaveLength(100)\n})\n"})
    _git(wt, "add", "-A")
    _git(wt, "commit", "-qm", "Pagina a lista de pedidos")
    _write(wt, {"web/OrdersTable.tsx": "export function OrdersTable() {\n  const [cursor, setCursor] = useState(null)\n"
                                       "  const { rows, next } = useOrders({ cursor })\n  return (\n    <section>\n      <Table rows={rows} />\n"
                                       "      <Pager next={next} onNext={setCursor} />\n    </section>\n  )\n}\n"})
    s, agent = session("acme", api, "d0000001", "Paginação na lista de pedidos", wt, "feature/ac-214-paginacao")
    s.user(42, "A lista de pedidos trava com muitos registros. Quero paginação.")
    s.tool(41, CLICKUP + "create_task", {"name": "Paginação na lista de pedidos", "list_id": "1"},
           {"success": True, "task_id": "ac214demo", "task_url": "https://app.clickup.com/t/ac214demo"})
    s.say(40, "Card criado. Dividi em duas partes: o backend cria o endpoint paginado e o frontend troca a tabela.")
    s.tool(39, CLICKUP + "update_task", {"task_id": "ac214demo", "status": "em desenvolvimento"}, {"success": True, "task_id": "ac214demo"})
    s.tool(38, "Agent", {"subagent_type": "backend", "description": "Endpoint paginado", "prompt": "…"})
    s.tool(37, "Agent", {"subagent_type": "frontend", "description": "Botões de página", "prompt": "…"})
    a = agent("b1", "backend", "Endpoint paginado")
    a.user(38, "Crie o endpoint paginado em src/orders/list.ts.")
    a.tool(30, "Edit", {"file_path": str(wt / "src/orders/list.ts")})
    a.say(12, "Usei cursor em vez de offset. O limite máximo ficou em 100 por página.")
    a.tool(1, "Bash", {"command": "npm test -- orders", "description": "Rodando os testes de pedidos"}, None)
    a.save()
    a = agent("f1", "frontend", "Botões de página")
    a.user(37, "Ligue a tabela ao endpoint paginado.")
    a.tool(0.5, "Edit", {"file_path": str(wt / "web/OrdersTable.tsx")}, None)
    a.save()
    s.save()

    # 2. Revisão
    wt = tree(api, "ac-209-csv", "feature/ac-209-exportar-csv")
    _write(wt, {"src/invoices/csv.ts": "export function toCsv(rows) {\n  return rows.map((r) => r.map(quote).join(\",\")).join(\"\\n\")\n}\n"})
    s, agent = session("acme", api, "d0000002", "Exportar faturas em CSV", wt, "feature/ac-209-exportar-csv")
    s.user(95, "Implemente o card de exportação de faturas.")
    s.tool(94, CLICKUP + "get_task", {"task_id": "ac209demo"}, card("ac209demo", "Exportar faturas em CSV", "em desenvolvimento"))
    s.say(20, "Implementação pronta. Chamei o revisor.")
    s.tool(19, "Bash", {"command": "curl -s -X POST http://localhost:8100/po/tasks/ac209demo/agent-review"}, "{}")
    s.tool(18, "Agent", {"subagent_type": "code-reviewer", "description": "Revisar CSV", "prompt": "…"})
    a = agent("r1", "code-reviewer", "Revisar CSV")
    a.tool(1, "Read", {"file_path": str(wt / "src/invoices/csv.ts")}, None)
    a.save()
    s.save()

    # 3. Esperando uma decisão
    s, _ = session("acme", api, "d0000003", "Login com código de acesso")
    s.user(15, "Quero login sem senha, com um código.")
    s.say(9, "Escrevi a spec, mas falta uma decisão sua sobre o envio do código.")
    s.tool(9, "AskUserQuestion", {"questions": [{"question": "Por onde o código deve ser enviado?",
                                                "options": [{"label": "E-mail"}, {"label": "SMS"}]}]}, None)
    s.save(9)

    # 4. QA
    s, agent = session("acme", api, "d0000004", "Corrigir fuso horário nos relatórios")
    s.user(180, "Os relatórios viram o dia no horário errado.")
    s.tool(178, CLICKUP + "get_task", {"task_id": "ac202demo"}, card("ac202demo", "Corrigir fuso horário nos relatórios", "em revisão"))
    s.tool(30, CLICKUP + "update_task", {"task_id": "ac202demo", "status": "em teste"}, {"success": True, "task_id": "ac202demo"})
    s.tool(6, CLICKUP + "create_task_comment", {"task_id": "ac202demo", "comment_text": "QA iniciado"}, {"success": True})
    a = agent("q1", "qa", "Validar a virada do dia")
    a.tool(2, "Bash", {"command": "pytest", "description": "Testando a virada do dia"}, None)
    a.save()
    s.lines.append({"type": "pr-link", "prNumber": 87, "prUrl": "https://github.com/acme/api/pull/87"})
    s.save()

    # 5. Outra conta, outro repositório
    wt = tree(lab, "31-comparar", "exp/31-comparar")
    _write(wt, {"eval/sample.py": "def load_sample(path):\n    return read(path).sample(500, seed=7)\n"})
    s, agent = session("lab", lab, "d0000005", "Comparar duas versões do modelo", wt, "exp/31-comparar")
    s.user(25, "Compare as duas versões numa amostra fixa.")
    s.tool(24, "Agent", {"subagent_type": "data-analyst", "description": "Preparar amostra", "prompt": "…"})
    a = agent("d1", "data-analyst", "Preparar amostra")
    a.tool(1, "Write", {"file_path": str(wt / "eval/sample.py")}, None)
    a.save()
    s.save()

    # 6. Terminada, na conta pessoal
    s, _ = session("pessoal", site, "d0000006", "Página de contato")
    s.user(130, "Crie uma página de contato simples.")
    s.say(120, "Página criada e testada no celular.", end=True)
    s.save(120)
    # 7. Conversa aberta com a conta errada (o mapa manda usar `pessoal`)
    s, _ = session("acme", site, "d0000007", "Ajustar cores do tema")
    s.user(1500, "Deixe o tema mais claro.")
    s.say(1490, "Ajustei as cores.", end=True)
    s.save(1490)


def machine(home):
    """Resposta fictícia do wt-monitor, para o modo demo nunca mostrar processos reais."""
    now, home, gb = time.time(), Path(home), 1e9

    def group(rel, branch, cpu, rss, wait, level, *procs):
        ctl = {"cpu": level, "want": level, "weight": 100, "high": 0, "low": 0, "inside": 0, "mem": 0, "throttled": 0, "err": ""}
        return {"path": str(home / rel), "name": rel[4:], "branch": branch, "cpu": cpu, "rss": rss * gb, "threads": 12 * len(procs),
                "nproc": len(procs), "claude": True, "wait": wait, "waiting": wait / 60, "ctl": ctl, "aff": ["0-15"],
                "procs": [{"pid": 4000 + i, "cmd": c, "pct": p, "rss": rss * gb / len(procs), "cpu": i} for i, (c, p) in enumerate(procs)]}
    api = "dev/acme/api"
    return {
        "t": now, "root": str(home / "dev"), "mem": {"total": 32 * gb, "avail": 14 * gb}, "load": [6.1, 5.2, 4.0],
        "psi": {"cpu": 12.0, "mem": 1.0}, "control": {"enabled": True, "supported": True, "mem_low": True, "focus": None},
        "cfg": {"cpu_pct": 300, "mem_bytes": 4 * gb, "wait_pct": 30},
        "cores": [72, 18, 9, 40, 88, 94, 81, 22, 12, 25, 77, 97, 90, 41, 13, 20],
        "alerts": [{"t": now - 60, "msg": "CPU disputada: lab/modelos: 41% do tempo pronto para rodar ficou na fila"}],
        "events": [{"t": now - 7200, "path": str(home / "dev/pessoal/site"), "name": "pessoal/site", "session": "d0000006",
                    "msg": "Página criada e testada no celular."}],
        "groups": [group("dev/lab/modelos/.worktrees/31-comparar", "exp/31-comparar", 340, 4.4, 41, "baixa", ("python eval/run.py", 330), ("claude", 10)),
                   group(api + "/.worktrees/ac-214-paginacao", "feature/ac-214-paginacao", 128, 1.2, 3, "alta", ("node jest orders", 120), ("claude", 8)),
                   group(api + "/.worktrees/ac-209-csv", "feature/ac-209-exportar-csv", 9, 0.6, 1, "normal", ("claude", 9)),
                   group("dev/pessoal/site", "main", 0, 0.3, 0, "normal", ("claude", 0))]}


def monitor(home, method, path):
    """Faz o papel do wt-monitor no modo demo. Ações respondem que deram certo e não fazem nada."""
    if method != "GET":
        return 204, "text/plain", b""
    api = str(Path(home) / "dev/acme/api")
    out = {"/api": lambda: machine(home), "/api/control": lambda: {"enabled": True, "auth": True, "supported": True},
           "/api/notify": lambda: {"configured": True, "enabled": True},
           "/api/open": lambda: {"enabled": True, "auth": True, "editor": "code"},
           "/api/terminals": lambda: {"enabled": True, "auth": True, "terms": [
               {"id": 1, "path": api + "/.worktrees/ac-214-paginacao", "name": "acme/api", "kind": "claude", "alive": True, "exit": None, "demo": True},
               {"id": 2, "path": api, "name": "acme/api", "kind": "shell", "alive": True, "exit": None, "demo": True}]}}[path]()
    return 200, "application/json", json.dumps(out).encode()
