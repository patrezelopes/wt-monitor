'use strict';
const $ = (id) => document.getElementById(id);
/** Cria um elemento. Texto sempre entra como nó de texto: nada vindo das transcrições vira HTML. */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'style') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? 'true' : v);
  }
  e.append(...kids.flat(9).filter((x) => x != null && x !== false && x !== ''));
  return e;
}

// Coordenadas em pixels nativos do mapa; na tela tudo é 2x.
const SALAS = {
  plan: { nome: 'Planejamento', x: 56, y: 54, senta: true, slots: [[56, 92], [56, 154]] },
  impl: { nome: 'Implementação', x: 216, y: 54, senta: true, slots: [[150, 92], [282, 92], [216, 154], [216, 92], [150, 154], [282, 154]] },
  rev: { nome: 'Revisão', x: 376, y: 54, senta: true, slots: [[376, 92], [376, 154]] },
  qa: { nome: 'QA', x: 56, y: 220, senta: true, slots: [[56, 258], [56, 320]] },
  voce: { nome: 'Sua mesa', x: 146, y: 220, slots: [[146, 278], [286, 278], [180, 312], [252, 312]] },
  fim: { nome: 'Entrega', x: 376, y: 220, slots: [[376, 288], [350, 314], [404, 288]] },
};
const FIGURA = { voce: 0, po: 1, backend: 2, frontend: 3, revisor: 4, qa: 5, dados: 6, entrega: 6 };
const STATUS = { waiting: 'esperando você', working: 'trabalhando', replied: 'respondeu', idle: 'parada' };
const CORES = ['#8fd8ff', '#e4b7ff', '#ffd08f', '#9be7b4', '#ffb3c7', '#c9d27a'];
const VISTAS = [['escritorio', 'Escritório'], ['board', 'Board'], ['codigo', 'Código'], ['terminais', 'Terminais'], ['maquina', 'Máquina']];

const S = { d: null, pasta: null, sel: null, agente: null, vista: 'escritorio', guia: 'conversa', busca: '', abertas: new Set(),
  chat: null, board: null, boardGeral: null, diff: null, wt: null, arq: null, arqDiff: null, erro: null, escolheu: false };
let token = null;

// ---- rede -------------------------------------------------------------------
if (location.hash.startsWith('#token=')) {
  localStorage.setItem('wt-office-token', decodeURIComponent(location.hash.slice(7)).trim());
  history.replaceState(null, '', location.pathname + location.search);
}
token = localStorage.getItem('wt-office-token');
async function api(rota, args) {
  const q = new URLSearchParams(Object.entries(args || {}).filter(([, v]) => v != null));
  const r = await fetch('/api/' + rota + '?' + q, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
  if (r.status === 401) throw new Error('token');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

// ---- utilidades ---------------------------------------------------------------
const sessao = () => S.d && S.d.sessions.find((s) => s.id === S.sel);
const projeto = (p) => S.d.projects.find((x) => x.path === p);
const corDe = (p) => CORES[S.d.projects.map((x) => x.path).sort().indexOf(p) % CORES.length];
/** Cada conversa tem um personagem fixo, o mesmo na lista, no mapa e no chat. */
const figura = (s) => 1 + [...s.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 7;
const conta = (n) => (n === 'default' ? 'padrão' : n);
const plural = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);
function quando(ts) {
  if (!ts) return '';
  const min = (Date.now() / 1000 - ts) / 60;
  if (min < 1) return 'agora';
  if (min < 60) return 'há ' + Math.floor(min) + ' min';
  const d = new Date(ts * 1000), hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? hora : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + hora;
}
const rosto = (fig) => h('span', { class: 'rosto', 'aria-hidden': true, style: { backgroundPosition: `-10px ${-(fig * 80 + 12)}px`, backgroundColor: '#3d4461' } });
/** Só `código` e **negrito**; o resto fica como texto. */
function formata(t) {
  return t.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).map((p) => p.length > 2 && p[0] === '`' && p.endsWith('`') ? h('code', null, p.slice(1, -1))
    : p.length > 4 && p.startsWith('**') && p.endsWith('**') ? h('b', null, p.slice(2, -2)) : p);
}
/** Troca o conteúdo só quando muda, preservando rolagem e foco. */
function pinta(el, chave, filhos) {
  chave = JSON.stringify(chave);
  if (el._chave === chave) return;
  el._chave = chave;
  const foco = el.contains(document.activeElement) && document.activeElement.dataset.k;
  const topo = el.scrollTop;
  el.replaceChildren(...[filhos()].flat(9).filter((x) => x != null && x !== false));
  el.scrollTop = topo;
  if (foco) [...el.querySelectorAll('[data-k]')].find((x) => x.dataset.k === foco)?.focus();
}
const errada = (s) => s.expected && s.expected !== s.account;

// ---- navegação ------------------------------------------------------------------
function abre(id, extra) {
  const s = S.d.sessions.find((x) => x.id === id);
  if (!s) return;
  S.escolheu = true;
  if (S.sel !== id) Object.assign(S, { chat: null, diff: null, wt: null, arq: null, arqDiff: null, board: null });
  Object.assign(S, { sel: id, agente: null }, extra);
  if (S.pasta) S.pasta = s.project;
  tudo();
  busca();
}
function vista(v) { S.vista = v; tudo(); busca(); }

// ---- barra lateral ---------------------------------------------------------------
function lateral() {
  const q = S.busca.toLowerCase();
  const bate = (s) => !q || [s.title, s.branch, s.project, ...s.cards].some((x) => x && x.toLowerCase().includes(q));
  const ordem = { waiting: 0, working: 1, replied: 2, idle: 3 };
  const grupos = S.d.projects.map((p) => ({ p, ss: S.d.sessions.filter((s) => s.project === p.path && bate(s))
    .sort((a, b) => ordem[a.status] - ordem[b.status] || b.updated - a.updated) })).filter((g) => g.ss.length);
  pinta($('pastas'), [grupos.map((g) => [g.p, g.ss.map((s) => [s.id, s.title, s.status, s.status === 'idle' || s.status === 'replied' ? quando(s.updated) : 0])]), S.pasta, S.sel, q, [...S.abertas]], () => [
    h('button', { class: 'pasta', 'data-k': 'todas', 'aria-pressed': !S.pasta ? 'true' : 'false', onclick: () => { S.pasta = null; tudo(); busca(); } }, h('strong', null, 'Todas as pastas')),
    grupos.map(({ p, ss }) => {
      const max = q || S.abertas.has(p.path) ? ss.length : 5;
      const mistura = p.expected && p.accounts.some((a) => a !== p.expected);
      return h('section', null,
        h('button', { class: 'pasta', 'data-k': p.path, 'aria-pressed': S.pasta === p.path ? 'true' : 'false', onclick: () => { S.pasta = p.path; const s = sessao(); if (!s || s.project !== p.path) abre(ss[0].id); else { tudo(); busca(); } } },
          h('span', null, h('strong', { class: 'corta', style: { color: corDe(p.path) } }, p.name), h('span', { class: 'mini fraco corta', style: { display: 'block' }, title: p.path }, p.label)),
          h('span', { class: 'conta corta' + (mistura ? ' erro' : ''), title: 'Conta: ' + p.accounts.map(conta).join(', ') + (mistura ? '. O mapa pede ' + conta(p.expected) : '') }, conta(p.accounts[0]) + (p.accounts.length > 1 ? ' +' + (p.accounts.length - 1) : ''))),
        ss.slice(0, max).map((s) => h('button', { class: 'chat', 'data-k': s.id, 'aria-current': s.id === S.sel ? 'true' : 'false', onclick: () => abre(s.id), title: s.title },
          rosto(figura(s)), h('span', null, h('span', { class: 'corta' }, s.title),
            h('span', { class: 'mini st-' + s.status + (s.status === 'idle' || s.status === 'replied' ? ' fraco' : '') }, STATUS[s.status] + (s.status === 'idle' || s.status === 'replied' ? ', ' + quando(s.updated) : ''))))),
        ss.length > max && h('button', { class: 'mais', 'data-k': 'mais' + p.path, onclick: () => { S.abertas.add(p.path); lateral(); } }, 'Mostrar mais ' + (ss.length - max)));
    }),
    !grupos.length && h('p', { class: 'mais' }, q ? 'Nenhuma conversa encontrada.' : 'Nenhuma conversa nos últimos ' + S.d.days + ' dias.'),
  ]);
}

// ---- escritório -------------------------------------------------------------------
function pessoas() {
  const out = [];
  const nome = (s) => (S.pasta ? 'orquestrador' : projeto(s.project).name.split('/').pop());
  for (const s of S.d.sessions) {
    if (S.pasta && s.project !== S.pasta) continue;
    const eu = { k: s.id, s, fig: figura(s), nome: nome(s) };
    const vivos = s.agents.filter((a) => a.working);
    if (s.status === 'waiting') out.push({ ...eu, sala: 'voce', espera: true, fala: s.ask.text });
    else if (s.status === 'replied') out.push({ ...eu, sala: 'voce', pronto: true, fala: 'Respondeu: ' + s.title });
    // Com todas as pastas na tela, quem delegou é representado pelos agentes que chamou.
    else if (s.status === 'working' && (S.pasta || !vivos.length)) out.push({ ...eu, sala: 'plan', fala: s.tool || (vivos.length ? 'Acompanhando ' + plural(vivos.length, 'agente', 'agentes') : 'Pensando') });
    for (const a of vivos) out.push({ k: s.id + a.id, s, a, fig: FIGURA[a.role], nome: a.type, sala: a.stage, fala: a.tool || a.desc || 'Começando' });
  }
  return out.sort((x, y) => (y.espera ? 1 : 0) - (x.espera ? 1 : 0) || (y.s.id === S.sel) - (x.s.id === S.sel) || y.s.updated - x.s.updated);
}
function escritorio(el) {
  if (!el.querySelector('.planta')) {
    el._chave = null;
    el.replaceChildren(h('div', { class: 'mapa' }, h('div', null, h('div', { class: 'planta' },
      Object.entries(SALAS).map(([id, r]) => h('div', { class: 'sala', 'data-sala': id, style: { left: 608 + r.x * 2 + 'px', top: 128 + r.y * 2 + 'px' } }, r.nome)),
      h('div', { class: 'voce', style: { left: '1040px', top: '586px' } }, 'Você')), h('div', { class: 'aviso', role: 'status' }))));
  }
  const planta = el.querySelector('.planta'), uso = {}, vistos = new Set();
  const todos = pessoas();
  for (const g of todos) {
    const r = SALAS[g.sala], n = uso[g.sala] = (uso[g.sala] ?? -1) + 1;
    if (n >= r.slots.length) continue;
    vistos.add(g.k);
    let b = [...planta.querySelectorAll('.gente')].find((x) => x.dataset.k === g.k);
    if (!b) {
      b = h('button', { 'data-k': g.k }, h('span', { class: 'topo' }, h('span', { class: 'fala' }), h('span', { class: 'placa' }, h('span', { class: 'luz' }), h('span', { class: 'corta' }))), h('i'));
      planta.append(b);
    }
    const [px, py] = r.slots[n], on = g.s.id === S.sel;
    b.className = 'gente' + (r.senta ? ' senta' : '') + (on ? ' sel' : '') + (g.espera ? ' espera' : g.pronto ? ' pronto' : ' ativo');
    Object.assign(b.style, { left: 608 + px * 2 + 'px', top: 128 + py * 2 + 'px', zIndex: 2 + py });
    b.querySelector('i').style.backgroundPosition = `${r.senta ? -56 : 0}px ${-g.fig * 80}px`;
    b.querySelector('.fala').textContent = g.fala;
    b.querySelector('.placa .corta').textContent = g.nome;
    b.setAttribute('aria-label', `${g.nome}, ${g.s.title}: ${g.fala}`);
    b.onclick = () => { abre(g.s.id, { agente: g.a ? g.a.id : null, guia: 'conversa' }); };
  }
  planta.querySelectorAll('.gente').forEach((b) => { if (!vistos.has(b.dataset.k)) b.remove(); });
  planta.querySelectorAll('.sala').forEach((x) => {
    const r = SALAS[x.dataset.sala], sobra = (uso[x.dataset.sala] ?? -1) + 1 - r.slots.length;
    x.textContent = r.nome + (sobra > 0 ? ` (+${sobra})` : '');
  });
  const av = el.querySelector('.aviso');
  av.hidden = todos.length > 0;
  av.textContent = S.d.ready ? 'Ninguém trabalhando aqui agora. As conversas antigas estão na lista ao lado.' : 'Lendo as conversas…';
}

// ---- board ---------------------------------------------------------------------------
function ato(a) {
  const nome = S.boardGeral?.cards.find((c) => c.id === a.card)?.name || a.name || a.card;
  return h('div', { class: 'ato' }, h('span', { class: 'fraco' }, quando(a.ts)),
    h('span', null, h('b', null, a.who), ' ' + a.text, a.status && a.write ? ` → ${a.status}` : '', nome ? h('span', { class: 'fraco' }, ' · ' + nome) : '',
      a.ok === false && h('span', { class: 'erro-t' }, ' (falhou)')),
    h('span', { class: 'fraco mini' }, `${a.provider}, ${a.via}`));
}
function board(el) {
  const b = S.boardGeral;
  pinta(el, ['board', b, S.sel, S.pasta, Math.floor(Date.now() / 60000)], () => {
    if (!b) return h('p', { class: 'vazio' }, 'Lendo a atividade nos boards…');
    if (!b.acts.length) return h('p', { class: 'vazio' }, 'Nenhum agente mexeu num board aqui nos últimos ' + S.d.days + ' dias. Quando um orquestrador criar, mover ou comentar um card, aparece nesta tela.');
    const cols = new Map();
    for (const c of b.cards) { const k = c.status || 'sem status visto'; cols.set(k, [...(cols.get(k) || []), c]); }
    const escritas = b.acts.filter((a) => a.write);
    return h('div', { class: 'rola' },
      h('p', { class: 'fraco' }, 'Quem atualiza o board é o orquestrador de cada projeto. Aqui aparece o último status que os agentes leram ou gravaram, que pode não ser o atual.'),
      h('div', { class: 'colunas' }, [...cols].map(([nome, cs]) => h('div', { class: 'coluna' }, h('strong', null, `${nome} (${cs.length})`),
        cs.map((c) => h('button', { class: 'card', 'data-k': c.id, 'aria-current': c.session === S.sel ? 'true' : 'false', onclick: () => abre(c.session, { guia: 'board' }) },
          h('span', { class: 'mini fraco' }, c.id), h('b', null, c.name || 'Card sem nome visto'), h('span', { class: 'mini fraco' }, 'visto ' + quando(c.statusTs || c.ts))))))),
      h('section', null, h('h2', null, 'O que os agentes fizeram'), escritas.length ? escritas.slice(0, 100).map(ato) : h('p', { class: 'fraco' }, 'Só leituras até agora.')));
  });
}

// ---- código ----------------------------------------------------------------------------
function linhasDiff(texto) {
  let a = 0, b = 0;
  const out = [];
  for (const l of texto.replace(/\n$/, '').split('\n')) {
    const m = l.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/);
    if (m) { a = +m[1]; b = +m[2]; out.push(['h', '', '', '', m[3].trim() || `linha ${b}`]); continue; }
    if (!out.length || l[0] === '\\') continue; // cabeçalho do git
    if (l[0] === '+') out.push(['a', '', b++, '+', l.slice(1)]);
    else if (l[0] === '-') out.push(['r', a++, '', '-', l.slice(1)]);
    else out.push(['', a++, b++, '', l.slice(1)]);
  }
  return out;
}
function codigo(el) {
  const d = S.diff, s = sessao();
  pinta(el, ['codigo', d, S.sel, S.arq, S.arqDiff, M.up, M.editor, M.termos], () => {
    if (!s) return h('p', { class: 'vazio' }, 'Escolha uma conversa para ver o código que ela alterou.');
    if (!d) return h('p', { class: 'vazio' }, 'Comparando arquivos…');
    if (!d.worktrees.length) return h('p', { class: 'vazio' }, 'Esta pasta não é um repositório git, então não há diferenças para mostrar.');
    let dir = null;
    const lista = d.files.map((f) => {
      const i = f.path.lastIndexOf('/'), pasta = f.path.slice(0, Math.max(i, 0));
      const cab = pasta !== dir && h('div', { class: 'dir' }, pasta || './');
      dir = pasta;
      return [cab, h('button', { class: 'arq', 'data-k': f.path, 'aria-current': f.path === S.arq ? 'true' : 'false', title: f.path + (f.uncommitted ? ' (não commitado)' : ''), onclick: () => { S.arq = f.path; S.arqDiff = null; tudo(); arquivo(); } },
        h('span', { class: 'corta' }, (f.uncommitted ? '● ' : '') + f.path.slice(i + 1)),
        h('span', { class: 'mini' }, f.state === '?' ? h('span', { class: 'mais-l' }, 'novo') : f.state === 'D' ? h('span', { class: 'menos-l' }, 'apagado') : [h('span', { class: 'mais-l' }, '+' + (f.add ?? '?')), ' ', h('span', { class: 'menos-l' }, '-' + (f.del ?? '?'))]))];
    });
    const x = S.arqDiff;
    const nota = !d.files.length ? 'Nada alterado em relação a ' + d.base + '.' : !x ? 'Abrindo o arquivo…' : x.hidden ? 'Conteúdo oculto: este arquivo costuma guardar senhas ou chaves.' : x.note || (!x.text ? 'Sem diferença de conteúdo.' : null);
    return h('section', { class: 'ide', 'aria-label': 'Alterações de código' },
      h('div', { class: 'ide-topo' },
        h('select', { 'aria-label': 'Worktree', 'data-k': 'wt', onchange: (e) => { Object.assign(S, { wt: e.target.value, arq: null, arqDiff: null, diff: null }); tudo(); busca(); } },
          d.worktrees.map((w) => { const o = h('option', { value: w.path }, (w.branch || 'sem branch') + ', ' + w.path.split('/').slice(-2).join('/')); o.selected = w.path === d.wt; return o; })),
        h('span', { class: 'fraco mini' }, `${plural(d.total, 'arquivo', 'arquivos')} em relação a ${d.base}. ● não commitado`), h('span', { class: 'linha' }, atalhos(d.wt))),
      h('div', { class: 'arquivos' }, lista, d.total > d.files.length && h('p', { class: 'mais' }, `Mostrando ${d.files.length} de ${d.total}.`)),
      h('div', { class: 'diff', tabindex: 0, 'data-k': 'diff', 'aria-label': S.arq || 'Diferenças' }, nota ? h('p', { class: 'vazio', style: { fontFamily: 'system-ui', whiteSpace: 'normal' } }, nota)
        : h('div', null, linhasDiff(x.text).slice(0, 6000).map(([c, n1, n2, sinal, t]) => h('div', { class: 'dl ' + c }, h('b', null, String(n1)), h('b', null, String(n2)), h('u', null, sinal), h('span', null, t))),
          x.cut && h('div', { class: 'dl h' }, 'Arquivo grande: só o começo é mostrado.'))));
  });
}

// ---- contas ------------------------------------------------------------------------------
function contas(el) {
  pinta(el, ['contas', S.d.accounts, S.d.projects.map((p) => [p.path, p.accounts, p.expected]), S.d.mapped], () => h('div', { class: 'rola' },
    h('h2', null, 'Uma conta do Claude por pasta'),
    h('p', { class: 'fraco', style: { maxWidth: '70ch' } }, S.d.mapped ? 'O mapa vem de ~/.config/wt-monitor/accounts. Em laranja, pastas com conversas abertas em outra conta.'
      : 'Ainda não há mapa em ~/.config/wt-monitor/accounts, então a tela mostra só as contas usadas em cada pasta. Veja docs/accounts.pt-BR.md para configurar.'),
    h('p', null, 'Contas encontradas: ', S.d.accounts.map((a, i) => [i ? ', ' : '', h('b', null, conta(a.name)), h('span', { class: 'fraco mono' }, ` ~/${a.dir}`)])),
    h('table', null, h('thead', null, h('tr', null, h('th', null, 'Pasta'), h('th', null, 'Conta no mapa'), h('th', null, 'Contas usadas'))),
      h('tbody', null, S.d.projects.map((p) => h('tr', null, h('td', null, h('b', { style: { color: corDe(p.path) } }, p.name), h('div', { class: 'mini fraco' }, p.label)),
        h('td', null, p.expected ? conta(p.expected) : h('span', { class: 'fraco' }, 'fora do mapa')),
        h('td', null, p.accounts.map((a, i) => [i ? ', ' : '', h('span', { class: p.expected && a !== p.expected ? 'st-waiting' : null }, conta(a) + (p.expected && a !== p.expected ? ' (diferente do mapa)' : ''))]))))))));
}

// ---- conversa ---------------------------------------------------------------------------------
function mensagens(s) {
  const out = [], ag = S.agente && s.agents.find((a) => a.id === S.agente);
  const fig = ag ? FIGURA[ag.role] : figura(s), nome = ag ? ag.type : 'Orquestrador';
  let acoes = [], n = 0;
  const fecha = () => {
    if (!acoes.length) return;
    const ls = acoes, erros = ls.filter((e) => e.error).length;
    out.push(h('details', { class: 'acoes' }, h('summary', { 'data-k': 'acoes' + ls[0].n }, plural(ls.length, 'ação', 'ações') + (erros ? `, ${erros} com erro` : '') + ': ' + ls[ls.length - 1].text),
      h('ul', null, ls.map((e) => h('li', { class: e.error ? 'erro-t' : null, title: e.detail }, e.text)))));
    acoes = [];
  };
  for (const e of S.chat.events) {
    if (e.kind === 'tool') { acoes.push(e); continue; }
    fecha(); n++;
    if (e.kind === 'prompt') out.push(h('div', { class: 'msg eu' }, h('div', null, h('strong', { class: 'q' }, ag ? 'Orquestrador' : 'Você'), formata(e.text))));
    else if (e.kind === 'note') out.push(h('p', { class: 'fraco mini' }, e.text));
    else if (e.kind === 'delegate') out.push(h('p', { class: 'fraco mini', style: { marginLeft: '46px' } }, e.text));
    else if (e.kind === 'ask') out.push(h('div', { class: 'msg' }, rosto(fig), h('div', null, h('strong', { class: 'q' }, nome), formata(e.text), e.answer && h('div', { class: 'fraco' }, 'Você respondeu: ' + e.answer))));
    else out.push(h('div', { class: 'msg' }, rosto(fig), h('div', null, h('strong', { class: 'q' }, nome), formata(e.text))));
  }
  fecha();
  if (S.chat.dropped) out.unshift(h('p', { class: 'fraco mini' }, `${S.chat.dropped} registros mais antigos não são mostrados.`));
  return n || out.length ? out : [h('p', { class: 'fraco' }, 'Sem mensagens ainda.')];
}
function detalhe() {
  const el = $('detalhe'), s = sessao();
  if (!s) return pinta(el, 'vazio', () => h('p', { class: 'vazio' }, S.d.ready ? 'Escolha uma conversa na lista ou clique em um agente.' : 'Lendo as conversas…'));
  if (!el.querySelector('.corpo')) { el._chave = null; el.replaceChildren(h('div', { class: 'cab' }), h('div', { class: 'guias' }), h('div', { class: 'corpo', tabindex: 0, 'aria-label': 'Conteúdo da conversa' }), h('div', { class: 'rodape' })); }
  const [cab, guias, corpo, pe] = el.children, ag = S.agente && s.agents.find((a) => a.id === S.agente);
  pinta(cab, [s.id, s.title, s.status, s.branch, s.account, s.expected, s.prs, s.ask, s.cards, S.agente, M.up, M.editor, M.termos], () => [
    h('div', { class: 'mini fraco' }, `${projeto(s.project).name}, conta ${conta(s.account)}`, errada(s) && h('span', { class: 'st-waiting' }, ` (o mapa pede ${conta(s.expected)})`)),
    h('h2', null, s.title),
    h('div', { class: 'mini' }, h('span', { class: 'st-' + s.status }, STATUS[s.status]), s.branch && h('span', { class: 'mono fraco' }, ' ' + s.branch)),
    s.prs.length > 0 && h('div', { class: 'mini' }, s.prs.slice(-4).map((p, i) => [i ? ' ' : '', h('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer' }, 'PR #' + p.n)])),
    s.cwd && h('div', { class: 'linha' }, atalhos(s.cwd)),
    s.ask && h('div', { class: 'pergunta' }, h('b', null, 'Esperando você'), '\n' + s.ask.text, s.ask.options.length > 0 && '\n' + s.ask.options.map((o) => '• ' + o).join('\n')),
    ag && h('button', { class: 'contorno', 'data-k': 'volta', onclick: () => { S.agente = null; S.chat = null; tudo(); busca(); } }, 'Vendo ' + ag.type + '. Voltar à conversa'),
  ]);
  rodape(pe, s);
  const G = [['conversa', 'Conversa'], ['agentes', `Agentes (${s.agents.length})`], ['board', 'Board']];
  pinta(guias, [S.guia, s.agents.length, s.id], () => G.map(([id, nome]) => h('button', { 'data-k': id, 'aria-pressed': S.guia === id ? 'true' : 'false', onclick: () => { S.guia = id; tudo(); busca(); } }, nome)));
  const abertos = new Set([...corpo.querySelectorAll('details[open] summary')].map((x) => x.dataset.k));
  const noFim = corpo.scrollHeight - corpo.scrollTop - corpo.clientHeight < 60;
  const antes = corpo._chave, troca = corpo._de !== s.id + S.agente + S.guia;
  const chave = S.guia === 'conversa' ? S.chat && [S.chat.id, S.chat.agent, S.chat.events.length, S.chat.dropped, S.chat.events.at(-1), S.chat.events.filter((e) => e.error || e.answer).length]
    : S.guia === 'agentes' ? s.agents.map((a) => [a.id, a.working, a.tool, quando(a.updated)]) : [S.board, S.boardGeral && S.boardGeral.cards.length];
  pinta(corpo, [s.id, S.agente, S.guia, chave], () => {
    if (S.guia === 'agentes') return s.agents.length ? [...s.agents].reverse().map((a) => h('button', { class: 'agente', 'data-k': a.id, onclick: () => { Object.assign(S, { agente: a.id, guia: 'conversa', chat: null }); tudo(); busca(); } },
      rosto(FIGURA[a.role]), h('span', null, h('b', null, a.type), h('div', { class: 'corta' }, a.desc), h('div', { class: 'mini ' + (a.working ? 'st-working' : 'fraco') }, a.working ? a.tool || 'trabalhando' : 'terminou, ' + quando(a.updated))))) : h('p', { class: 'fraco' }, 'Esta conversa não chamou outros agentes.');
    if (S.guia === 'board') return !S.board ? h('p', { class: 'fraco' }, 'Lendo…') : S.board.length ? S.board.map(ato) : h('p', { class: 'fraco' }, 'Nenhuma ação em board nesta conversa.');
    return S.chat ? mensagens(s) : h('p', { class: 'fraco' }, 'Abrindo a conversa…');
  });
  if (corpo._chave !== antes) {
    corpo.querySelectorAll('details summary').forEach((x) => { if (abertos.has(x.dataset.k)) x.parentNode.open = true; });
    if (S.guia === 'conversa' && (troca || noFim)) corpo.scrollTop = corpo.scrollHeight;
  }
  if (S.guia !== 'conversa' || S.chat) corpo._de = s.id + S.agente + S.guia;
}

// ---- nova tarefa ------------------------------------------------------------------------------------
const aspas = (t) => "'" + t.replaceAll("'", "'\\''") + "'";
function destino() {
  const p = projeto(S.pasta || sessao()?.project) || S.d.projects[0];
  return p && { p, conta: p.expected || p.accounts[0] };
}
function comando(texto) {
  const { p, conta: c } = destino();
  return `cd ${aspas(p.path)} && ${comConta(c)} claude ${texto.startsWith('-') ? '-- ' : ''}${aspas(texto)}`;
}

// ---- pintura e atualização ----------------------------------------------------------------------------
function tudo() {
  if (!S.d) return;
  lateral();
  $('ver-contas').setAttribute('aria-pressed', S.vista === 'contas');
  pinta($('abas'), S.vista, () => VISTAS.map(([id, n]) => h('button', { 'data-k': id, 'aria-pressed': S.vista === id ? 'true' : 'false', onclick: () => vista(id) }, n)));
  const meus = S.d.sessions.filter((s) => !S.pasta || s.project === S.pasta);
  const esp = meus.filter((s) => s.status === 'waiting').length;
  const ativos = meus.reduce((n, s) => n + (s.status === 'working') + s.agents.filter((a) => a.working).length, 0);
  $('pasta-nome').textContent = S.pasta ? projeto(S.pasta)?.name || S.pasta : 'Todas as pastas';
  $('resumo').textContent = S.erro || plural(ativos, 'agente trabalhando', 'agentes trabalhando') + (esp ? `, ${esp} esperando você` : '');
  document.title = (esp ? `(${esp}) ` : '') + 'Escritório';
  const d = destino();
  $('nova-onde').textContent = d ? `em ${d.p.name}, com a conta ${conta(d.conta)}.${podeTerminal() ? '' : ' Cole o comando no terminal.'}` : '';
  if (!$('enviar-nova').disabled) $('enviar-nova').textContent = podeTerminal() ? 'Iniciar tarefa' : 'Copiar comando';
  ({ escritorio, board, codigo, contas, terminais, maquina })[S.vista]($('vista'));
  detalhe();
}
/** Pede o que a tela atual precisa; descarta a resposta se a seleção mudou no caminho. */
async function busca() {
  const s = sessao(), sel = S.sel, ag = S.agente, pasta = S.pasta, tarefas = [];
  const pede = (p, usa) => tarefas.push(p.then(usa).catch((e) => { if (e.message === 'token') semToken(); }));
  if (s && S.guia === 'conversa') pede(api('chat', { session: sel, agent: ag }), (r) => { if (S.sel === sel && S.agente === ag) S.chat = r; });
  if (S.vista === 'board' || S.guia === 'board') pede(api('board', { project: pasta }), (r) => { if (S.pasta === pasta) { S.boardGeral = r; S.board = r.acts.filter((a) => a.session === S.sel); } });
  if (s && S.vista === 'codigo') {
    const wt = S.wt;
    pede(api('diff', { session: sel, wt }), async (r) => {
      if (S.sel !== sel || S.wt !== wt) return;
      S.diff = r;
      if (!r.files.some((f) => f.path === S.arq)) { S.arq = r.files[0]?.path ?? null; S.arqDiff = null; }
      await arquivo();
    });
  }
  await Promise.all(tarefas);
  tudo();
}
async function arquivo() {
  const path = S.arq, session = S.sel, wt = S.diff?.wt;
  if (!path) return;
  const r = await api('file', { session, wt, path }).catch(() => ({ text: '', note: 'Não consegui abrir este arquivo.' }));
  if (S.arq === path && S.sel === session) { S.arqDiff = r; tudo(); }
}
let pediuToken = false;
function semToken() {
  if (pediuToken) return;
  pediuToken = true;
  document.body.replaceChildren(h('p', { class: 'vazio', style: { gridColumn: '1/-1' } }, 'Este Escritório pede um token. Abra o endereço com /#token= seguido do conteúdo do arquivo office-token do servidor.'));
}
let volta = 0;
async function ciclo() {
  try {
    const r = await api('state', { v: S.d?.version });
    const novo = !r.same;
    S.erro = null;
    if (novo) {
      S.d = r;
      const antes = S.sel;
      // Até a carga terminar (ou você escolher), a seleção acompanha a conversa mais importante.
      if (!sessao() || !S.escolheu) S.sel = (r.sessions.find((s) => s.status === 'waiting') || r.sessions.find((s) => s.status === 'working') || r.sessions[0])?.id ?? null;
      if (S.sel !== antes) Object.assign(S, { chat: null, diff: null, wt: null, arq: null, arqDiff: null, board: null });
      if (r.ready) S.escolheu = true;
    }
    tudo();
    // O código pode mudar sem a transcrição mudar (um comando longo gravando arquivos).
    if (novo || (S.vista === 'codigo' && volta % 3 === 0)) await busca();
  } catch (e) {
    if (e.message === 'token') return semToken();
    S.erro = 'Sem conexão com o serviço. Tentando de novo…';
    $('resumo').textContent = S.erro;
  }
  volta++;
  setTimeout(ciclo, document.hidden ? 10000 : 2000);
}

/** O wt-monitor é outro serviço; ele guarda a porta deste para o caminho de volta. Se este navegador já pode agir aqui,
 *  o token vai junto no fragmento (nunca enviado a servidor), porque cada porta tem o seu próprio localStorage. */
const urlMonitor = (porta, frag = '') => `http://${location.hostname}:${porta || 8765}/?office=${location.port || 80}${frag}`;
const fragToken = () => (M.auth ? '#token=' + localStorage.getItem('wt-office-monitor') : '');
$('ir-monitor').href = urlMonitor();
$('ir-monitor').addEventListener('click', async (e) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey) { e.currentTarget.href = urlMonitor(0, fragToken()); return; }
  e.preventDefault();
  const m = await api('monitor').catch(() => ({ up: true }));
  if (m.up) { location.href = urlMonitor(m.port, fragToken()); return; }
  const av = $('troca-aviso');
  av.textContent = 'O wt-monitor está desligado. Ligue com: make install';
  av.hidden = false;
  setTimeout(() => { av.hidden = true; }, 8000);
});

$('busca').addEventListener('input', (e) => { S.busca = e.target.value.trim(); if (S.d) lateral(); });
$('ver-contas').addEventListener('click', () => vista('contas'));
$('nova').addEventListener('submit', async (e) => {
  e.preventDefault();
  const t = $('pedido').value.trim();
  if (!t || !S.d || !destino()) return;
  if (podeTerminal()) {
    const b = $('enviar-nova');
    b.disabled = true;
    b.textContent = 'Iniciando…';
    try { if (await iniciaTarefa(t)) $('pedido').value = ''; } finally { b.disabled = false; tudo(); }
    return;
  }
  const cmd = comando(t);
  $('comando').hidden = false;
  $('comando').textContent = cmd;
  const botao = e.target.querySelector('button');
  try { await navigator.clipboard.writeText(cmd); botao.textContent = 'Copiado'; } catch { botao.textContent = 'Copie abaixo'; }
  setTimeout(tudo, 2000);
});
// monitor.js completa as telas; começa quando os dois arquivos carregaram.
addEventListener('DOMContentLoaded', ciclo);
