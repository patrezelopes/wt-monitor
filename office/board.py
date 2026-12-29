"""Reconhece, nas chamadas de ferramenta dos agentes, o que eles fizeram num board.

O Escritório não fala com o ClickUp e não tem token: quem cuida do card é o orquestrador de cada
projeto. Aqui só interpretamos o que ficou registrado na transcrição, por dois caminhos: ferramentas
MCP (`mcp__...ClickUp__clickup_update_task`) e bridges HTTP chamadas por `curl` (`/po/tasks/<id>/...`).
"""

import json
import re

PROVIDERS = [("clickup", "ClickUp"), ("linear", "Linear"), ("atlassian", "Jira"), ("jira", "Jira"),
             ("trello", "Trello"), ("asana", "Asana")]
READ = re.compile(r"^(get|list|search|filter|find|fetch|resolve|read|download|query)")
OPS = {
    "create_task": "criou o card", "update_task": "atualizou o card", "create_task_comment": "comentou no card",
    "create_comment": "comentou no card", "delete_task": "apagou o card", "move_task": "moveu o card de lista",
    "add_time_entry": "registrou horas", "start_time_tracking": "iniciou o cronômetro",
    "stop_time_tracking": "parou o cronômetro", "attach_task_file": "anexou um arquivo",
    "add_tag_to_task": "adicionou uma tag", "remove_tag_from_task": "removeu uma tag",
    "get_task": "leu o card", "get_task_comments": "leu os comentários",
}
# Ações da bridge usada nos projetos -> (texto, fase)
BRIDGE = {
    "start": ("iniciou o trabalho do PO", "PO"), "spec-ready": ("entregou a spec", "spec pronta"),
    "agent-claim": ("assumiu o card", "implementando"), "agent-review": ("mandou para revisão", "em revisão"),
    "agent-staging": ("mandou para staging", "staging"), "agent-qa-start": ("iniciou o QA", "em QA"),
    "agent-qa-done": ("concluiu o QA", "QA concluído"), "agent-done": ("encerrou o card", "concluído"),
    "description": ("reescreveu a descrição", None), "comment": ("comentou no card", None),
    "attach-evidence": ("anexou evidência", None), "move": ("moveu o card", None), "status": ("mudou o status", None),
}
PO_URL = re.compile(r"/po/(tasks|jobs|qa)(?:/([^\s\"'/?&;|)]+))?(?:/([\w-]+))?")
CARD = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{2,39}")
# Corpo de heredoc é conteúdo de arquivo, não comando executado.
HEREDOC = re.compile(r"<<-?\s*([\"']?)(\w+)\1([^\n]*)\n.*?(?:^\s*\2\s*$|\Z)", re.S | re.M)
VAR = re.compile(r"\$\{?(\w+)\}?")


def _card(v):
    v = str(v or "")
    return v if CARD.fullmatch(v) else None


def from_tool(name, inp):
    """Lista de ações no board desta chamada (vazia quando não tem relação com board)."""
    inp = inp if isinstance(inp, dict) else {}
    if name.startswith("mcp__"):
        return _from_mcp(name, inp)
    if name in ("Bash", "bash"):
        return _from_bash(str(inp.get("command") or ""))
    return []


def _from_mcp(name, inp):
    server, _, op = name[5:].rpartition("__")
    provider = next((label for key, label in PROVIDERS if key in server.lower()), None)
    if not provider:
        return []
    op = re.sub(r"^(clickup|linear|jira|trello|asana)_", "", op)
    status = inp.get("status")
    status = status if isinstance(status, str) else None
    text = OPS.get(op, op.replace("_", " "))
    if op == "update_task" and status:
        text = "mudou o status do card"
    return [{"provider": provider, "via": "MCP", "op": op, "text": text, "write": not READ.match(op),
             "card": _card(inp.get("task_id") or inp.get("taskId") or inp.get("issueIdOrKey")),
             "status": status, "name": inp.get("name") if op in ("create_task", "update_task") else None}]


def _from_bash(cmd):
    if "/po/" not in cmd or not re.search(r"\b(curl|http|wget)\b", cmd):
        return []
    cmd = HEREDOC.sub(r"\3\n", cmd)
    env = {m[1]: m[2] for m in re.finditer(r"(?:^|[\s;&(])(\w+)=[\"']?([\w.:/-]+)", cmd)}
    out = []
    # Um `curl` por trecho, para o -X de uma chamada não valer para a outra.
    for part in re.split(r"(?=\bcurl\b)", cmd):
        if not part.startswith("curl"):
            continue
        for m in PO_URL.finditer(part):
            kind, card, action = m.groups()
            card = VAR.sub(lambda v: env.get(v[1], v[0]), card or "")
            method = re.search(r"(?:-X|--request)[\s=]*[\"']?([A-Z]+)", part)
            sends = re.search(r"\s(-d|--data\S*|-F|--form\S*|--json)\b", part)
            method = method[1] if method else ("POST" if sends else "GET")
            write = method != "GET"
            text, phase = BRIDGE.get(action or "", (None, None))
            if not text or not write:
                text, phase = ("alterou o card" if write else "leu o card" if kind == "tasks" else "consultou a fila"), None
            out.append({"provider": "ClickUp", "via": "bridge", "op": action or kind, "text": text, "write": write,
                        "card": _card(card), "status": phase, "name": None})
    return out


def from_result(op, text):
    """Dados do card presentes na resposta (id, nome, status, url). Só entende JSON; o resto é ignorado."""
    try:
        d = json.loads(text)
    except (ValueError, TypeError, RecursionError):
        return {}
    if not isinstance(d, dict):
        return {}
    if op in ("get_task", "create_task", "update_task"):
        cid, url = d.get("task_id") or d.get("id"), d.get("task_url") or d.get("url")
    else:
        return {}
    st = d.get("status")
    if isinstance(st, dict):
        st = st.get("status")
    url = url if isinstance(url, str) and url.startswith("https://app.clickup.com/") else None
    out = {"card": _card(cid), "name": d.get("name"), "status": st, "url": url}
    return {k: v for k, v in out.items() if isinstance(v, str) and v}
