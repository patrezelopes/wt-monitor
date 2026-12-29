"""Ponte para o wt-monitor desta máquina: CPU, memória, prioridade, terminais e editor.

O Escritório não ganha poder nenhum com isto: repassa só as rotas abaixo e quem autoriza é o
wt-monitor, com o token que o navegador envia. Nada aqui lê, guarda ou acrescenta esse token.
"""

import http.client
import re
import socket
import threading
from urllib.parse import urlsplit

ROUTES = [("GET", r"/api"), ("GET|POST", r"/api/(control|notify|open|terminals)"), ("POST", r"/api/control/focus"),
          ("DELETE", r"/api/terminals/\d{1,9}")]
FORWARD = ("X-WT", "X-WT-Token", "Content-Type")
MAX_BODY = 65536


def permitted(method, path):
    return any(re.fullmatch(m, method) and re.fullmatch(p, path) for m, p in ROUTES)


def call(port, method, path, headers, body=b""):
    """(status, tipo, corpo) da resposta do wt-monitor; 502 quando ele está desligado."""
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    try:
        conn.request(method, path, body or None, {k: headers[k] for k in FORWARD if headers.get(k)})
        r = conn.getresponse()
        return r.status, r.getheader("Content-Type") or "text/plain", r.read()
    except (OSError, http.client.HTTPException):
        return 502, "application/json", b'{"error":"wt-monitor desligado"}'
    finally:
        conn.close()


def same_origin(headers):
    """Navegadores sempre mandam Origin no WebSocket; outro site nunca coincide com o endereço do painel."""
    host = headers.get("Host")
    return bool(host) and urlsplit(headers.get("Origin") or "").netloc == host


def tunnel(client, port, term, headers):
    """Liga o WebSocket do navegador ao do terminal. O token vai na primeira mensagem e o wt-monitor o confere."""
    key = headers.get("Sec-WebSocket-Key") or ""
    if not re.fullmatch(r"[A-Za-z0-9+/=]{16,64}", key):
        return False
    try:
        up = socket.create_connection(("127.0.0.1", port), 5)
    except OSError:
        return False
    up.settimeout(None)
    client.settimeout(None)
    up.sendall((f"GET /ws/term/{term} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())

    def pump(src, dst):
        try:
            while True:
                data = src.recv(65536)
                if not data:
                    break
                dst.sendall(data)
        except OSError:
            pass
        for s in (src, dst):
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    t = threading.Thread(target=pump, args=(up, client), daemon=True)
    t.start()
    pump(client, up)
    t.join(5)
    up.close()
    return True
