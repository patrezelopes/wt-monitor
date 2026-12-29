// Ponta a ponta no Chrome: Escritório + wt-monitor de verdade, com um `claude` e um editor falsos numa home isolada.
// Uso: node office/tests/e2e.mjs [pasta para capturas]   (precisa de `cargo build --release`, Chrome e playwright)
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync, existsSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const repo = new URL('../..', import.meta.url).pathname;
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'wt-office-e2e-')));
const home = join(tmp, 'home'), root = join(home, 'dev'), api = join(root, 'acme', 'api'), log = join(tmp, 'claude.log');
for (const d of [api, join(home, 'bin'), join(home, '.config/wt-monitor'), join(home, '.claude-acme/projects'), join(home, '.claude-acme/sessions')]) mkdirSync(d, { recursive: true });
execFileSync('git', ['init', '-q', api]);
writeFileSync(join(home, '.config/wt-monitor/accounts'), '~/dev/acme = acme\n');
writeFileSync(join(home, '.bash_profile'), 'export PATH="$HOME/bin:$PATH"; PS1="$ "\n');
writeFileSync(join(home, 'bin/editor-falso'), `#!/bin/sh\necho "$1" > ${tmp}/editor.log\n`, { mode: 0o755 });
// Imita o que o Escritório observa: transcrição, registro da sessão aberta e mensagens digitadas.
writeFileSync(join(home, 'bin/claude'), `#!/usr/bin/env python3
import json, os, sys, time, pathlib
conf = pathlib.Path(os.environ.get('CLAUDE_CONFIG_DIR') or os.path.expanduser('~/.claude')); args = sys.argv[1:]
sid = args[1] if args[:1] == ['--resume'] else 'aaaaaaaa-0000-4000-8000-000000000001'
open(${JSON.stringify(log)}, 'a').write(json.dumps([str(conf), os.getcwd(), args]) + '\\n')
folder = conf / 'projects' / os.getcwd().replace('/', '-'); folder.mkdir(parents=True, exist_ok=True)
def line(kind, content, **extra):
    ts = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    with open(folder / (sid + '.jsonl'), 'a') as f:
        f.write(json.dumps({'type': kind, 'timestamp': ts, 'cwd': os.getcwd(), 'message': {'content': content, **extra}}) + '\\n')
reg = conf / 'sessions' / (str(os.getpid()) + '.json')
def status(s): reg.write_text(json.dumps({'pid': os.getpid(), 'sessionId': sid, 'status': s}))
def turn(text): line('user', text); line('assistant', [{'type': 'text', 'text': 'Recebi: ' + text}], stop_reason='end_turn')
if args[:1] != ['--resume']: turn(args[-1])
status('idle'); print('CLAUDE FALSO', flush=True)
for l in sys.stdin:
    l = l.rstrip('\\n').replace('\\x1b[200~', '').replace('\\x1b[201~', '')
    if l == 'sair': break
    if l == 'permissao': status('waiting'); continue
    turn(l)
reg.unlink()
`, { mode: 0o755 });

const livre = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const [PM, PO] = [await livre(), await livre()];
const env = { ...process.env, HOME: home, SHELL: '/bin/bash', XDG_CONFIG_HOME: '', WT_TOKEN_FILE: join(tmp, 'token'), WT_EDITOR: join(home, 'bin/editor-falso'), CLAUDE_CONFIG_DIR: '', PYTHONDONTWRITEBYTECODE: '1' };
const procs = [spawn(join(repo, 'target/release/wt-monitor'), [root, String(PM), '--terminals'], { env, stdio: 'ignore' }),
  spawn('python3', ['-m', 'office', '--port', String(PO), '--monitor-port', String(PM)], { env, cwd: repo, stdio: 'ignore' })];
let falhas = 0;
const ok = (c, nome, extra = '') => { console.log(`${c ? 'ok  ' : 'FALHA'} ${nome} ${c ? '' : extra}`); if (!c) falhas++; };
const url = `http://127.0.0.1:${PO}/`;
let b;
try {
  for (let i = 0; i < 60; i++) { if ((await fetch(url + 'mon/api').catch(() => ({}))).ok) break; await new Promise((r) => setTimeout(r, 100)); }
  const token = readFileSync(join(tmp, 'token'), 'utf8').trim();
  const post = (rota, h, corpo = `path=${encodeURIComponent(api)}`) => fetch(url + 'mon' + rota, { method: 'POST', headers: h, body: corpo }).then((r) => r.status);
  ok(await post('/api/terminals', {}) === 403, 'POST sem X-WT é recusado');
  ok(await post('/api/terminals', { 'X-WT': '1' }) === 403, 'POST sem token é recusado pelo wt-monitor');
  ok(await post('/event', { 'X-WT': '1' }) === 404, 'rota fora da lista não é repassada');
  const origem = await new Promise((r) => { const s = net.connect(PO, '127.0.0.1', () => s.write(`GET /ws/term/1 HTTP/1.1\r\nHost: 127.0.0.1:${PO}\r\nOrigin: http://mal.example\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`)); s.once('data', (d) => { r(String(d).slice(9, 12)); s.destroy(); }); });
  ok(origem === '403', 'WebSocket de outro site é recusado', origem);

  b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  p.setDefaultTimeout(9000);
  p.on('pageerror', (e) => ok(false, 'erro na página', e.message));
  await p.goto(url);
  await p.waitForFunction(() => M.termos);
  ok(await p.textContent('#enviar-nova') === 'Copiar comando', 'sem token, só copia o comando');
  await p.goto(url + '#monitor=' + token);
  await p.waitForFunction(() => M.auth);
  ok(!p.url().includes(token), 'o token sai da barra de endereço');

  // Sem conversas ainda não há pasta de destino: a primeira nasce num terminal comum.
  await p.evaluate((d) => rodaNoTerminal(d, `CLAUDE_CONFIG_DIR="$HOME/.claude-acme" claude 'primeira'`), api);
  await p.waitForSelector('.chat');
  await p.waitForFunction(() => sessao() && terminalDe(sessao()));
  ok(true, 'a conversa é ligada ao terminal dela');
  await p.waitForSelector('textarea');
  await p.fill('textarea', "linha 1 com d'água\ne `crase` $HOME");
  await p.press('textarea', 'Enter');
  await p.waitForSelector('.msg:has-text("Recebi: linha 1")');
  ok(await p.inputValue('textarea') === '', 'responder pela tela chega ao agente');

  await p.click('#abas >> text=Escritório');
  await p.fill('#pedido', "Trocar o texto d'água; $(touch /tmp/nao) `x`");
  await p.click('#enviar-nova');
  await p.waitForFunction(() => M.metas.length === 2);
  for (let i = 0; i < 80 && readFileSync(log, 'utf8').trim().split('\n').length < 2; i++) await p.waitForTimeout(100);
  const [conf, cwd, args] = JSON.parse(readFileSync(log, 'utf8').trim().split('\n')[1] || '[]');
  ok(conf === join(home, '.claude-acme') && cwd === api, 'tarefa nova usa a conta e a pasta certas', conf + ' ' + cwd);
  ok(args?.[0] === "Trocar o texto d'água; $(touch /tmp/nao) `x`" && !existsSync('/tmp/nao'), 'o texto chega literal, sem virar comando', args);

  await p.evaluate(() => fechaTerminal(M.metas[1].id));
  await p.waitForFunction(() => M.metas.length === 1);
  await p.evaluate(() => M.abas.get(M.metas[0].id).manda('permissao\r'));
  await p.waitForSelector('text=Responder no terminal');
  ok((await p.textContent('.pergunta')).includes('Esperando você'), 'pedido de permissão aparece como espera');
  await p.evaluate(() => M.abas.get(M.metas[0].id).manda('sair\r'));
  await p.click('text=Retomar aqui');
  await p.waitForFunction(() => sessao().live && terminalDe(sessao()));
  ok(JSON.parse(readFileSync(log, 'utf8').trim().split('\n').at(-1))[2][0] === '--resume', 'retoma a conversa encerrada');

  await p.click('#abas >> text=Máquina');
  await p.waitForSelector('.wts .abre');
  await p.click('.wts >> text=/Abrir no/');
  for (let i = 0; i < 30 && !existsSync(join(tmp, 'editor.log')); i++) await p.waitForTimeout(100);
  ok(readFileSync(join(tmp, 'editor.log'), 'utf8').trim() === api, 'abre o worktree no editor');
  if (process.argv[2]) await p.screenshot({ path: join(process.argv[2], 'e2e.png') });

  await p.click('#ir-monitor');
  await p.waitForURL((u) => u.port === String(PM));
  await p.waitForFunction(() => TERM.authed);
  ok(!p.url().includes(token), 'ir para o wt-monitor já leva a permissão, e o token sai da barra de endereço', p.url());
} catch (e) { ok(false, 'teste interrompido', e.message.slice(0, 400)); if (b && process.argv[2]) await b.contexts()[0]?.pages()[0]?.screenshot({ path: join(process.argv[2], 'e2e.png') }); } finally {
  await b?.close();
  procs.forEach((x) => x.kill());
  await new Promise((r) => setTimeout(r, 300));
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(falhas ? 1 : 0);
