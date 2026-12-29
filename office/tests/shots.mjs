// Capturas das telas com os dados fictícios. Uso: node office/tests/shots.mjs <url> <pasta de saída>
// Precisa do playwright (PLAYWRIGHT=/caminho/node_modules/playwright/index.mjs) e do Chrome.
import { mkdirSync } from 'node:fs';
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const [url, dir] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const p = await b.newPage({ viewport: { width: 1600, height: 940 } });
let erros = 0;
p.on('pageerror', (e) => { erros++; console.log('ERRO', e.message); });
p.on('console', (m) => { if (m.type() === 'error') { erros++; console.log('CONSOLE', m.text()); } });
const carregou = async () => (await (await fetch(url + 'health')).json()).ready;
for (let i = 0; i < 50 && !(await carregou().catch(() => false)); i++) await new Promise((r) => setTimeout(r, 100));
await p.goto(url);
await p.waitForSelector('.gente');
const foto = async (n) => { await p.waitForTimeout(400); await p.screenshot({ path: `${dir}/${n}.png` }); };
await foto('office');
await p.click('.chat:has-text("Paginação")');
await p.click('#abas >> text=Código');
await p.click('.arq:has-text("list.ts")');
await p.waitForSelector('.dl');
await foto('office-code');
await p.click('#abas >> text=Board');
await p.click('.guias >> text=Board');
await p.waitForSelector('.card');
await foto('office-board');
await p.click('#ver-contas');
await p.click('.guias >> text=Agentes');
await foto('office-accounts');
await p.click('#abas >> text=Máquina');
await p.click('.guias >> text=Conversa');
await p.click('.wts .abre >> nth=1');
await p.waitForSelector('.ajustes');
await p.waitForTimeout(6000); // enche um pouco o gráfico do último minuto
await foto('office-machine');
await p.click('#abas >> text=Terminais');
await p.click('.mini-abas >> text="2"');
await p.waitForSelector('.tpainel >> nth=1');
await foto('office-terminals');
await p.setViewportSize({ width: 390, height: 844 });
for (const t of ['Escritório', 'Board', 'Código', 'Terminais', 'Máquina']) {
  await p.click(`#abas >> text=${t}`);
  await p.waitForTimeout(200);
  const w = await p.evaluate(() => document.documentElement.scrollWidth);
  if (w > 390) { erros++; console.log('largura no celular', t, w); }
}
await b.close();
process.exit(erros ? 1 : 0);
