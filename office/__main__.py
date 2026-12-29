import argparse
import errno
import os
import signal
import tempfile
import threading
from pathlib import Path

from . import demo
from .server import App, load_token, serve
from .transcripts import Store

LOOPBACK = ("127.0.0.1", "localhost", "::1")


def main():
    env = os.environ.get
    config = Path(env("XDG_CONFIG_HOME") or Path.home() / ".config") / "wt-monitor"
    p = argparse.ArgumentParser(prog="wt-office", description="Escritório dos agentes do Claude Code")
    p.add_argument("--port", type=int, default=int(env("WT_OFFICE_PORT") or 8770))
    p.add_argument("--bind", default=env("WT_OFFICE_BIND") or "127.0.0.1", help="fora do loopback, o token é obrigatório")
    p.add_argument("--home", action="append", help="pasta que contém .claude e .claude-* (padrão: a sua home; repetível)")
    p.add_argument("--days", type=int, default=int(env("WT_OFFICE_DAYS") or 14), help="idade máxima das conversas")
    p.add_argument("--token-file", default=env("WT_OFFICE_TOKEN_FILE") or config / "office-token")
    p.add_argument("--require-token", action="store_true", help="exige o token também em loopback")
    p.add_argument("--accounts-file", default=env("WT_ACCOUNTS_FILE") or config / "accounts", help="mapa pasta = conta")
    p.add_argument("--monitor-port", type=int, default=int(env("WT_PORT") or 8765), help="porta do painel wt-monitor, para o botão de troca")
    p.add_argument("--demo", action="store_true", help="usa dados fictícios, sem ler as suas conversas")
    a = p.parse_args()
    signal.signal(signal.SIGTERM, signal.default_int_handler)  # encerra limpo também pelo systemd e pelo docker
    try:
        if not a.demo:
            return run(a)
        with tempfile.TemporaryDirectory(prefix="wt-office-demo-") as tmp:
            demo.build(tmp)
            a.home, a.accounts_file = [tmp], Path(tmp) / ".config/wt-monitor/accounts"
            run(a, tmp)
    except KeyboardInterrupt:
        pass


def run(a, demo_home=None):
    env = os.environ.get
    homes = a.home or [h for h in (env("WT_OFFICE_HOME") or str(Path.home())).split(":") if h]
    store = Store([Path(h).resolve() for h in homes], a.days)
    token = load_token(a.token_file) if a.require_token or a.bind not in LOOPBACK else None
    app = App(store, a.port, token, a.accounts_file, a.monitor_port)
    app.demo = demo_home
    try:
        srv = serve(app, a.bind)
    except OSError as e:
        if e.errno != errno.EADDRINUSE:
            raise
        raise SystemExit(f"A porta {a.port} já está em uso, talvez por outro Escritório aberto. "
                         f"Feche-o ou escolha outra porta (make office OFFICE_PORT={a.port + 1}).\n"
                         f"Para ver quem a usa: ss -ltnp 'sport = :{a.port}'")
    threading.Thread(target=store.run, daemon=True).start()
    host = "127.0.0.1" if a.bind in ("0.0.0.0", "::") else a.bind
    print(f"Escritório em http://{host}:{a.port}/", flush=True)
    if token:
        print(f"Acesso com token. Abra o painel com /#token=<conteúdo de {a.token_file}>", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
