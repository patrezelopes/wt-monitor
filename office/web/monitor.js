'use strict';
/* O que vem do wt-monitor: máquina, prioridade, terminais e editor. Usa os utilitários de app.js. */
const M = { up: null, d: null, auth: false, termos: false, controle: false, editor: '', avisos: null, metas: [], abas: new Map(), ativa: null,
  layout: +localStorage.getItem('wt-office-layout') || 1, aberto: null, hist: new Map(), fixos: new Set(JSON.parse(localStorage.getItem('wt-office-fixos') || '[]')), foco: null };

// O token do wt-monitor chega uma vez no link (#monitor=…); o fragmento nunca é enviado a servidor nenhum.
function pegaToken() {
  const m = /[#&]monitor=([0-9a-f]{64})/.exec(location.hash);
  if (!m) return false;
  localStorage.setItem('wt-office-monitor', m[1]);
  history.replaceState(null, '', location.pathname + location.search);
  return true;
}
pegaToken();
addEventListener('hashchange', () => { if (pegaToken()) { sonda(); atualizaMaquina(); } });

async function mon(rota, metodo = 'GET', corpo) {
  const r = await fetch('/mon/api' + rota, { method: metodo, body: corpo && new URLSearchParams(corpo).toString(),
    headers: { 'X-WT': '1', 'X-WT-Token': localStorage.getItem('wt-office-monitor') || '', 'Content-Type': 'text/plain', ...(token ? { Authorization: 'Bearer ' + token } : {}) } });
  const texto = await r.text();
  let j = {};
  try { j = JSON.parse(texto); } catch { /* resposta em texto */ }
  return { ok: r.ok, status: r.status, j: j && typeof j === 'object' ? j : {}, texto };
}
let tAviso;
function avisa(texto) {
  const el = $('recado');
  el.textContent = texto;
  el.hidden = false;
  clearTimeout(tAviso);
  tAviso = setTimeout(() => { el.hidden = true; }, 6000);
}
const SEM_ACESSO = 'Este navegador ainda não tem permissão para agir. Rode “make office-open” na pasta do projeto uma vez.';
function motivo(r) {
  return r.status === 403 ? SEM_ACESSO : r.status === 502 ? 'O wt-monitor está desligado. Ligue com: make install' : r.status === 400 ? 'O wt-monitor só trabalha com repositórios dentro de ' + (M.d?.root || 'da pasta que ele observa') + '.'
    : r.status === 404 ? 'Esta função está desligada no wt-monitor.' : r.j.error || 'Não deu certo (' + r.status + ').';
}
const podeTerminal = () => M.termos && M.auth;

// ---- editor e atalhos ----------------------------------------------------------------
const nomeEditor = () => ({ code: 'VS Code', cursor: 'Cursor', codium: 'VSCodium', windsurf: 'Windsurf', zed: 'Zed' })[M.editor] || M.editor;
async function abreEditor(path) {
  const r = await mon('/open', 'POST', { path });
  avisa(r.ok ? `Abrindo no ${nomeEditor()}` : r.status === 503 ? 'Nenhum editor encontrado. Defina WT_EDITOR no serviço do wt-monitor.' : motivo(r));
}
const atalhos = (path) => M.up ? [
  M.editor && h('button', { class: 'contorno curto', 'data-k': 'ide' + path, title: 'Abre ' + path, onclick: (e) => { e.stopPropagation(); abreEditor(path); } }, 'Abrir no ' + nomeEditor()),
  M.termos && h('button', { class: 'contorno curto', 'data-k': 'sh' + path, onclick: (e) => { e.stopPropagation(); novoTerminal(path, 'shell'); } }, 'Terminal')] : [];

// ---- terminais --------------------------------------------------------------------------
const raizTerm = h('section', { class: 'terms' });
const terminalDe = (s) => s.live && M.metas.find((t) => t.alive && t.pid === s.live.leader);

async function criaTerminal(path, kind) {
  let r = await mon('/terminals', 'POST', { path, kind, cols: 100, rows: 30 });
  // Pasta sem git: o terminal abre na raiz observada e o comando entra na pasta certa.
  if (r.status === 400 && kind === 'shell' && M.d) r = await mon('/terminals', 'POST', { path: M.d.root, kind, cols: 100, rows: 30 });
  if (!r.ok) { avisa(motivo(r)); return null; }
  await listaTerminais();
  return r.j.id ?? null;
}
async function novoTerminal(path, kind) {
  const id = await criaTerminal(path, kind);
  if (id != null) mostraTerminal(id);
  return id;
}
function mostraTerminal(id) {
  M.ativa = id;
  vista('terminais');
  M.abas.get(id)?.x.focus();
}
async function fechaTerminal(id) {
  const r = await mon('/terminals/' + id, 'DELETE');
  if (!r.ok && r.status !== 404) return avisa(motivo(r));
  await listaTerminais();
  tudo();
}
async function listaTerminais() {
  const r = await mon('/terminals');
  M.termos = r.ok && !!r.j.enabled;
  if (r.ok) M.auth = !!r.j.auth;
  M.metas = r.ok && r.j.terms || [];
  for (const m of M.metas) if (!M.abas.has(m.id)) M.abas.set(m.id, painel(m)); else M.abas.get(m.id).m = m;
  for (const [id, p] of M.abas) if (!M.metas.some((m) => m.id === id)) { p.fim = true; p.ws?.close(); p.ro.disconnect(); p.x.dispose(); p.el.remove(); M.abas.delete(id); }
  if (!M.abas.has(M.ativa)) M.ativa = M.metas[0]?.id ?? null;
}
const nomeTerm = (m) => {
  const s = S.d?.sessions.find((x) => terminalDe(x)?.id === m.id);
  return s ? s.title : m.name.split('/').slice(-2).join('/') + (m.kind === 'claude' ? ' · claude' : '');
};
function painel(m) {
  const corpo = h('div', { class: 'tcorpo' });
  const el = h('div', { class: 'tpainel' }, corpo);
  const x = new Terminal({ fontFamily: 'ui-monospace, "JetBrains Mono", "DejaVu Sans Mono", Menlo, monospace', fontSize: 13, scrollback: 5000, cursorBlink: true,
    theme: { background: '#10131e', foreground: '#eef0fa', cursor: '#8fd8ff', selectionBackground: '#5a45d699' } });
  const fit = new FitAddon.FitAddon(), enc = new TextEncoder();
  x.loadAddon(fit);
  x.open(corpo);
  const p = { m, el, x, fit, ws: null, fim: false, visto: 0, manda: (t) => p.ws?.readyState === 1 && (p.ws.send(typeof t === 'string' ? enc.encode(t) : t), true) };
  p.ajusta = () => { if (el.isConnected && el.offsetParent) try { fit.fit(); } catch { /* ainda sem tamanho */ } };
  p.ro = new ResizeObserver(() => requestAnimationFrame(p.ajusta));
  p.ro.observe(corpo);
  x.onData((t) => p.manda(t));
  x.onBinary((t) => p.manda(Uint8Array.from(t, (c) => c.charCodeAt(0))));
  x.onResize(({ cols, rows }) => p.ws?.readyState === 1 && p.ws.send(JSON.stringify({ resize: [cols, rows] })));
  x.attachCustomKeyEventHandler((e) => {
    if (e.type !== 'keydown' || !e.ctrlKey || e.altKey) return true;
    const k = e.key.toLowerCase();
    if (k === 'c' && (e.shiftKey || x.hasSelection())) { e.preventDefault(); copia(x.getSelection()); x.clearSelection(); return false; }
    return !(e.shiftKey && k === 'v'); // o navegador cola
  });
  el.addEventListener('focusin', () => { if (M.ativa !== m.id) { M.ativa = m.id; pintaTerminais(); } });
  m.demo ? x.write(m.kind === 'claude' ? DEMO_CLAUDE : DEMO_SHELL) : liga(p);
  return p;
}
const DEMO_CLAUDE = '\x1b[32mdev@demo\x1b[0m:~/dev/acme/api$ claude\r\n\r\n\x1b[33m✻\x1b[0m Claude Code \x1b[2m(demonstração)\x1b[0m\r\n\r\n> A lista de pedidos trava com muitos registros. Quero paginação.\r\n\r\n\x1b[32m●\x1b[0m Card criado. Dividi em duas partes.\r\n  \x1b[2m⎿ backend: Endpoint paginado\r\n  ⎿ frontend: Botões de página\x1b[0m\r\n\r\n> ';
const DEMO_SHELL = '\x1b[32mdev@demo\x1b[0m:~/dev/acme/api$ git worktree list\r\n~/dev/acme/api                              [main]\r\n~/dev/acme/api/.worktrees/ac-209-csv        [feature/ac-209-exportar-csv]\r\n~/dev/acme/api/.worktrees/ac-214-paginacao  [feature/ac-214-paginacao]\r\n\x1b[32mdev@demo\x1b[0m:~/dev/acme/api$ ';
function liga(p) {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/term/${p.m.id}`);
  ws.binaryType = 'arraybuffer';
  p.ws = ws;
  ws.onopen = () => {
    ws.send(JSON.stringify({ token: localStorage.getItem('wt-office-monitor') || '' }));
    p.x.reset(); // o servidor reenvia a saída acumulada
    ws.send(JSON.stringify({ resize: [p.x.cols, p.x.rows] }));
  };
  ws.onmessage = (e) => {
    p.visto = Date.now();
    if (typeof e.data !== 'string') return p.x.write(new Uint8Array(e.data));
    try { const j = JSON.parse(e.data); if ('exit' in j) { p.m.alive = false; p.x.write(`\r\n\x1b[2m[encerrado com código ${j.exit}]\x1b[0m\r\n`); pintaTerminais(); } } catch { /* mensagem desconhecida */ }
  };
  ws.onclose = () => { p.ws = null; if (!p.fim && p.m.alive) setTimeout(() => !p.fim && liga(p), 1500); };
}
async function copia(t) {
  if (!t) return avisa('Nada selecionado. Se o programa usa o mouse, segure Shift ao arrastar.');
  try { await navigator.clipboard.writeText(t); avisa('Copiado'); } catch { avisa('O navegador não deixou copiar.'); }
}
function pintaTerminais() {
  if (!raizTerm.firstChild) raizTerm.append(h('div', { class: 'tbarra' }), h('div', { class: 'tgrade' }), h('p', { class: 'vazio' }));
  const [barra, grade, vazio] = raizTerm.children;
  const alvo = destino()?.p;
  pinta(barra, [M.metas.map((m) => [m.id, m.alive, nomeTerm(m)]), M.ativa, M.layout, alvo?.path, podeTerminal()], () => [
    h('div', { class: 'tabas' }, M.metas.map((m) => h('span', { class: 'taba' + (m.id === M.ativa ? ' on' : '') },
      h('button', { class: 'corta', 'data-k': 't' + m.id, 'aria-pressed': m.id === M.ativa ? 'true' : 'false', title: m.path, onclick: () => mostraTerminal(m.id) }, (m.alive ? '' : '✕ ') + nomeTerm(m)),
      h('button', { 'data-k': 'f' + m.id, 'aria-label': 'Encerrar ' + nomeTerm(m), title: 'Encerra o terminal e o que roda nele', onclick: () => fechaTerminal(m.id) }, '×')))),
    podeTerminal() && [
      alvo && h('button', { class: 'contorno curto', 'data-k': 'novo-sh', title: alvo.path, onclick: () => novoTerminal(alvo.path, 'shell') }, 'Novo terminal'),
      alvo && h('button', { class: 'contorno curto', 'data-k': 'novo-cl', title: alvo.path, onclick: () => novoTerminal(alvo.path, 'claude') }, 'Novo Claude'),
      h('button', { class: 'contorno curto', 'data-k': 'copia', onclick: () => { const x = M.abas.get(M.ativa)?.x; if (x) copia(x.getSelection()); } }, 'Copiar seleção'),
      h('div', { class: 'abas mini-abas', role: 'group', 'aria-label': 'Terminais lado a lado' }, [1, 2, 4].map((n) => h('button', { 'data-k': 'l' + n, 'aria-pressed': M.layout === n ? 'true' : 'false', onclick: () => { M.layout = n; localStorage.setItem('wt-office-layout', n); pintaTerminais(); } }, String(n))))]]);
  const i = Math.max(0, M.metas.findIndex((m) => m.id === M.ativa));
  const inicio = M.layout === 1 ? i : Math.floor(i / M.layout) * M.layout;
  const vis = M.metas.slice(inicio, inicio + M.layout).map((m) => M.abas.get(m.id));
  if (vis.length !== grade.children.length || vis.some((p, n) => grade.children[n] !== p.el)) grade.replaceChildren(...vis.map((p) => p.el));
  grade.dataset.n = vis.length;
  vis.forEach((p) => { p.el.classList.toggle('on', p.m.id === M.ativa && vis.length > 1); requestAnimationFrame(p.ajusta); });
  grade.hidden = !vis.length;
  vazio.hidden = vis.length > 0;
  vazio.textContent = M.up === false ? 'O wt-monitor está desligado, e é ele que abre os terminais. Ligue com: make install' : !M.termos ? 'Os terminais estão desligados no wt-monitor. Ligue com: make install TERMINALS=1'
    : !M.auth ? SEM_ACESSO : `Nenhum terminal aberto.${alvo ? ' Os botões acima abrem um em ' + alvo.name + '.' : ''}`;
}
function terminais(el) {
  if (raizTerm.parentNode !== el) { el._chave = null; el.replaceChildren(raizTerm); }
  pintaTerminais();
}

// ---- iniciar, responder, retomar -----------------------------------------------------------
const limpa = (t) => t.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, ' ');
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
/** Abre um shell e digita o comando quando o prompt se aquieta. */
async function rodaNoTerminal(path, cmd) {
  const id = await criaTerminal(path, 'shell');
  const p = id != null && M.abas.get(id);
  if (!p) return false;
  mostraTerminal(id);
  const t0 = Date.now();
  while (Date.now() - t0 < 10000 && !(p.visto && Date.now() - p.visto > 500)) await espera(100);
  if (!p.manda(cmd + '\r')) { avisa('O terminal não respondeu. Cole o comando nele.'); return false; }
  return true;
}
const comConta = (c) => (c === 'default' ? 'env -u CLAUDE_CONFIG_DIR' : `CLAUDE_CONFIG_DIR="$HOME/.claude-${c}"`);
const iniciaTarefa = (texto) => rodaNoTerminal(destino().p.path, comando(limpa(texto)));
function retoma(s) {
  if (s.live) return avisa('Esta conversa já está aberta em outro terminal.');
  return rodaNoTerminal(s.project, `cd ${aspas(s.home)} && ${comConta(s.account)} claude --resume ${aspas(s.id)}`);
}
async function responde(s, texto) {
  const t = terminalDe(s), p = t && M.abas.get(t.id);
  if (!p) return false;
  // Colagem delimitada: quebras de linha não enviam a mensagem pela metade.
  if (!p.manda('\x1b[200~' + limpa(texto) + '\x1b[201~')) return false;
  await espera(150);
  return p.manda('\r');
}
/** Rodapé da conversa: o que dá para fazer com ela agora. */
function rodape(el, s) {
  const t = terminalDe(s);
  const modo = !M.up || !M.termos ? 'nada' : t ? (s.status === 'waiting' ? 'escolha' : 'responde') : s.live ? 'fora' : s.status === 'working' ? 'nada' : 'fechada';
  pinta(el, [s.id, modo, M.auth, t?.id], () => {
    if (modo === 'nada') return [];
    if (modo === 'fora') return h('p', { class: 'mini fraco' }, 'Aberta em outro terminal. Para continuar por aqui, feche-a lá primeiro com /exit.');
    if (!M.auth) return h('p', { class: 'mini fraco' }, SEM_ACESSO);
    if (modo === 'fechada') return h('button', { class: 'primario', 'data-k': 'retoma', onclick: () => retoma(s) }, 'Retomar aqui');
    if (modo === 'escolha') return h('button', { class: 'primario', 'data-k': 'escolha', onclick: () => mostraTerminal(t.id) }, 'Responder no terminal');
    const campo = h('textarea', { rows: 2, 'data-k': 'resp', 'aria-label': 'Mensagem para o agente', placeholder: 'Escreva para o agente. Enter envia, Shift+Enter quebra a linha.' });
    const envia = async () => {
      const texto = campo.value.trim();
      if (!texto) return;
      const atual = S.d.sessions.find((x) => x.id === s.id);
      if (!atual || atual.status === 'waiting') return avisa('O agente está esperando uma escolha. Responda no terminal.');
      if (await responde(atual, texto)) campo.value = ''; else avisa('Não consegui enviar. Abra o terminal da conversa.');
    };
    campo.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); envia(); } });
    return [campo, h('div', { class: 'linha' }, h('button', { class: 'primario', 'data-k': 'envia', onclick: envia }, 'Enviar'), h('button', { class: 'contorno', 'data-k': 'verterm', onclick: () => mostraTerminal(t.id) }, 'Ver terminal'))];
  });
}

// ---- máquina ----------------------------------------------------------------------------------
const gb = (b) => (b / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + ' GB';
const GIB = 1024 ** 3;
function linha(vals, max) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), l = document.createElementNS(ns, 'polyline');
  svg.setAttribute('viewBox', '0 0 96 24'); svg.setAttribute('class', 'traco'); svg.setAttribute('aria-hidden', 'true');
  l.setAttribute('points', vals.map((v, i) => `${(i * 96 / 29).toFixed(1)},${(23 - 22 * Math.min(1, v / max)).toFixed(1)}`).join(' '));
  svg.append(l);
  return svg;
}
async function ajusta(path, corpo) {
  const r = await mon('/control', 'POST', { path, ...corpo });
  if (!r.ok) return avisa(motivo(r));
  setTimeout(atualizaMaquina, 1200); // o wt-monitor aplica no ciclo seguinte
}
async function focaEm(path) {
  const r = await mon('/control/focus', 'POST', { path: path || '' });
  if (!r.ok) return avisa(motivo(r));
  setTimeout(atualizaMaquina, 1200);
}
function prioridade(g) {
  const c = M.d.control, ctl = g.ctl;
  if (!M.controle || !ctl) return h('p', { class: 'fraco' }, 'O controle de prioridade está desligado no wt-monitor. Ligue com: make install CONTROL=1');
  if (!c.supported) return h('p', { class: 'fraco' }, 'Esta máquina não permite controlar a prioridade: ' + c.reason);
  if (!M.auth) return h('p', { class: 'fraco' }, SEM_ACESSO);
  const op = (nome, itens) => h('div', { role: 'group', 'aria-label': nome }, h('div', { class: 'mini fraco' }, nome), h('div', { class: 'abas mini-abas' },
    itens.map(([rot, on, fn]) => h('button', { 'data-k': g.path + nome + rot, 'aria-pressed': on ? 'true' : 'false', onclick: fn }, rot))));
  const mem = (k) => [0, 2, 4, 8, 16].map((n) => [n ? n + ' GB' : 'Não', Math.round((ctl[k] || 0) / GIB) === n, () => ajusta(g.path, { [k]: n })]);
  const foco = c.focus === g.path;
  return h('div', { class: 'ajustes' },
    op('Prioridade de CPU', ['baixa', 'normal', 'alta'].map((n) => [n[0].toUpperCase() + n.slice(1), ctl.want === n, () => ajusta(g.path, { cpu: n })])),
    op('Foco (todos os outros cedem a vez)', [['Desligado', !foco, () => foco && focaEm('')], ['Ligado', foco, () => focaEm(g.path)]]),
    op('Frear memória acima de', mem('high')), c.mem_low && op('Proteger memória', mem('low')),
    ctl.err && h('p', { class: 'erro-t' }, ctl.err));
}
function maquina(el) {
  const d = M.d;
  pinta(el, ['maquina', d, M.up, M.auth, M.controle, M.editor, M.termos, M.aberto, [...M.fixos], S.pasta, S.busca, S.d.version], () => {
    if (!d) return h('p', { class: 'vazio' }, M.up === false ? 'O wt-monitor está desligado, e é ele que mede a máquina. Ligue com: make install' : 'Medindo a máquina…');
    const n = d.cores.length || 1, usoCpu = d.cores.reduce((a, b) => a + b, 0) / n, usada = d.mem.total - d.mem.avail;
    const kpi = (nome, valor, resto) => h('div', { class: 'kpi' }, h('span', { class: 'mini fraco' }, nome), h('b', null, valor), h('span', { class: 'mini fraco' }, resto));
    const grupos = [...d.groups];
    for (const f of M.fixos) if (!grupos.some((g) => g.path === f)) grupos.push({ path: f, name: f.split('/').slice(-2).join('/'), branch: '', cpu: 0, rss: 0, threads: 0, nproc: 0, wait: 0, waiting: 0, procs: [], aff: [] });
    const q = S.busca.toLowerCase();
    const lista = grupos.filter((g) => (!S.pasta || g.path === S.pasta || g.path.startsWith(S.pasta + '/')) && (!q || (g.name + ' ' + g.branch).toLowerCase().includes(q)))
      .sort((a, b) => M.fixos.has(b.path) - M.fixos.has(a.path) || b.cpu - a.cpu);
    const corpo = lista.map((g) => {
      const ruim = g.wait >= d.cfg.wait_pct && g.waiting >= 0.3, on = M.aberto === g.path, ctl = g.ctl;
      const conversas = S.d.sessions.filter((s) => s.cwd && (s.cwd === g.path || s.cwd.startsWith(g.path + '/')) && (s.live || s.status === 'working'));
      const marca = [d.control?.focus === g.path && 'foco', ctl && ctl.want !== 'normal' && 'prioridade ' + ctl.want, ctl?.high > 0 && 'freia em ' + Math.round(ctl.high / GIB) + ' GB', ctl?.low > 0 && 'protege ' + Math.round(ctl.low / GIB) + ' GB'].filter(Boolean).join(', ');
      return [h('tr', { class: on ? 'on' : null },
        h('td', null, h('div', { class: 'nomewt' },
          h('button', { class: 'fixa', 'data-k': 'fx' + g.path, 'aria-pressed': M.fixos.has(g.path) ? 'true' : 'false', 'aria-label': 'Fixar ' + g.name, title: 'Manter no topo', onclick: () => { M.fixos.has(g.path) ? M.fixos.delete(g.path) : M.fixos.add(g.path); localStorage.setItem('wt-office-fixos', JSON.stringify([...M.fixos])); tudo(); } }, M.fixos.has(g.path) ? '★' : '☆'),
          h('button', { class: 'abre', 'data-k': 'ab' + g.path, 'aria-expanded': on ? 'true' : 'false', title: g.path, onclick: () => { M.aberto = on ? null : g.path; tudo(); } }, h('b', { class: 'corta' }, g.name), h('span', { class: 'mono fraco corta' }, g.branch || 'sem processos'), marca && h('span', { class: 'mini st-waiting' }, marca)))),
        h('td', { class: 'num' }, (g.cpu / n).toFixed(0) + '%', h('div', { class: 'mini ' + (ruim ? 'st-waiting' : 'fraco') }, 'fila ' + g.wait.toFixed(0) + '%')),
        h('td', null, linha(M.hist.get(g.path) || [0], Math.max(100, ...(M.hist.get(g.path) || [0])))),
        h('td', { class: 'num' }, gb(g.rss), h('div', { class: 'mini fraco' }, plural(g.threads, 'thread', 'threads'))),
        h('td', { class: 'acoes-wt' }, atalhos(g.path))),
      on && h('tr', { class: 'on' }, h('td', { colspan: 5 }, prioridade(g),
        conversas.length > 0 && h('p', null, 'Conversas: ', conversas.map((s, i) => [i ? ', ' : '', h('button', { class: 'elo', onclick: () => abre(s.id, { guia: 'conversa' }) }, s.title)])),
        h('div', { class: 'mini fraco' }, 'Processos' + (g.aff?.length ? ', cores permitidos ' + g.aff.join(' e ') : '')),
        g.procs.slice(0, 12).map((p) => h('div', { class: 'proc mono' }, h('span', null, String(p.pid)), h('span', { class: 'corta', title: p.cmd }, p.cmd), h('span', null, p.pct.toFixed(0) + '%'), h('span', null, gb(p.rss)), h('span', { class: 'fraco' }, 'core ' + p.cpu)))))];
    });
    return h('div', { class: 'rola' },
      h('div', { class: 'kpis' }, kpi('CPU', usoCpu.toFixed(0) + '%', `de ${n} cores, carga ${d.load[0].toFixed(1)}`), kpi('Memória', gb(usada), 'de ' + gb(d.mem.total)),
        kpi('Pressão de CPU', d.psi?.cpu != null ? d.psi.cpu.toFixed(0) + '%' : '—', 'tempo com tarefas na fila'),
        h('div', { class: 'kpi' }, h('span', { class: 'mini fraco' }, 'Uso por core'), h('div', { class: 'cores', role: 'img', 'aria-label': 'Uso de cada core: ' + d.cores.map((c) => c.toFixed(0) + '%').join(', ') }, d.cores.map((c, i) => h('i', { title: `core ${i}: ${c.toFixed(0)}%`, style: { height: Math.max(6, c) + '%', background: c > 85 ? 'var(--laranja)' : 'var(--verde)' } }))))),
      h('table', { class: 'wts' }, h('thead', null, h('tr', null, h('th', null, 'Worktree'), h('th', { class: 'num' }, 'CPU'), h('th', null, 'Último minuto'), h('th', { class: 'num' }, 'Memória'), h('th', null, 'Abrir'))),
        h('tbody', null, corpo.length ? corpo : h('tr', null, h('td', { colspan: 5, class: 'fraco' }, 'Nenhum worktree com processos aqui agora.')))),
      h('div', { class: 'duas' },
        h('section', null, h('h2', null, 'Tarefas concluídas'), d.events.length ? d.events.slice(0, 12).map((e) => {
          const s = S.d.sessions.find((x) => e.session && x.id.startsWith(e.session));
          return h(s ? 'button' : 'div', { class: 'feito', onclick: s && (() => abre(s.id, { guia: 'conversa' })) }, h('b', null, e.name), h('span', { class: 'fraco mini' }, ' ' + quando(e.t)), h('div', { class: 'resumo-t' }, e.msg));
        }) : h('p', { class: 'fraco' }, 'Nenhuma ainda.')),
        h('section', null, h('h2', null, 'Alertas'), d.alerts.length ? d.alerts.slice(0, 12).map((a) => h('div', { class: 'feito' }, h('span', { class: 'fraco mini' }, quando(a.t)), h('div', null, a.msg))) : h('p', { class: 'fraco' }, 'Nenhum.'))));
  });
}
async function atualizaMaquina() {
  const r = await mon('').catch(() => ({ ok: false, status: 0 }));
  const mudou = M.up !== r.ok;
  M.up = r.ok;
  if (r.ok) {
    M.d = r.j;
    for (const g of M.d.groups) M.hist.set(g.path, [...(M.hist.get(g.path) || []), g.cpu].slice(-30));
    for (const k of M.hist.keys()) if (!M.d.groups.some((g) => g.path === k)) M.hist.delete(k);
  } else M.d = null;
  if (S.d && (mudou || S.vista === 'maquina')) tudo();
}
/** Permissões, editor e avisos: mudam raramente. */
async function sonda() {
  const [c, o, a] = await Promise.all([mon('/control'), mon('/open'), mon('/notify')]).catch(() => []);
  if (!c) return;
  M.controle = c.ok && !!c.j.enabled;
  M.editor = o.ok && o.j.enabled ? o.j.editor : '';
  M.auth = !!(o.j.auth || c.j.auth);
  M.avisos = a.ok && a.j.configured ? !!a.j.enabled : null;
  const b = $('avisos');
  b.hidden = M.avisos === null;
  b.textContent = M.avisos ? 'Avisos ligados' : 'Avisos pausados';
  b.setAttribute('aria-pressed', M.avisos ? 'true' : 'false');
  await listaTerminais();
  if (S.d) tudo();
}
$('avisos').addEventListener('click', async () => {
  const r = await mon('/notify', 'POST', { on: M.avisos ? 0 : 1 });
  if (!r.ok) avisa(motivo(r));
  sonda();
});
let passo = 0;
async function cicloMonitor() {
  try {
    if (!document.hidden) {
      await atualizaMaquina();
      if (passo % 8 === 0) await sonda();
      else if (M.up && M.termos && M.auth && (S.vista === 'terminais' || passo % 2 === 0)) { await listaTerminais(); if (S.d) tudo(); }
    }
  } catch { /* sem conexão: tenta no próximo ciclo */ }
  passo++;
  setTimeout(cicloMonitor, 2000);
}
cicloMonitor();
