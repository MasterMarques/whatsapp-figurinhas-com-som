/**
 * Gera as imagens do painel para o README (docs/painel.gif e docs/painel.png), com o bot de demonstração
 * (scripts/demo-bot.mjs): nada se conecta no WhatsApp e o QR mostrado é falso.
 *   npm run capturas
 * Roda no Electron: abre o painel numa janela invisível, "digita" e "clica" como uma pessoa e grava os quadros.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, BrowserWindow, nativeTheme } from 'electron';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { startPanel } = await import(pathToFileURL(join(root, 'dist', 'src', 'desktop', 'panel.js')).href);
const WIDTH = 820, HEIGHT = 760;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

app.disableHardwareAcceleration();
// Sem await solto aqui: no Electron o "ready" só acontece depois que este arquivo termina de carregar.
app.whenReady().then(main).catch(error => { console.error(error); app.exit(1); });

async function main() {
nativeTheme.themeSource = 'light';

const frames = mkdtempSync(join(tmpdir(), 'quadros-'));
const dataDir = mkdtempSync(join(tmpdir(), 'painel-demo-'));
const panel = await startPanel({ dataDir, port: 4799, bot: { script: join(root, 'scripts', 'demo-bot.mjs') } });
const win = new BrowserWindow({ show: false, width: WIDTH, height: HEIGHT, useContentSize: true, paintWhenInitiallyHidden: true });
await win.loadURL(panel.url);
const js = code => win.webContents.executeJavaScript(code);

let count = 0;
const started = Date.now();
async function record(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const t = Date.now();
    const image = await win.webContents.capturePage();
    writeFileSync(join(frames, `q${String(count++).padStart(4, '0')}.png`), image.toPNG());
    await wait(Math.max(0, 100 - (Date.now() - t)));
  }
}
/** "Digita" num campo, uma letra por vez. */
async function type(selector, text) {
  for (let i = 1; i <= text.length; i++) {
    await js(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.focus(); e.value = ${JSON.stringify(text.slice(0, i))}; })()`);
    await record(60);
  }
}

// 1. QR para conectar → 2. conecta e chegam pedidos → 3. muda o nome e quem pode usar → 4. salvo, volta ao topo.
await record(3200);
// Conectou: mostra o aviso e desce até o registro, onde os pedidos vão chegando.
await record(1000);
await js(`document.getElementById('logs').scrollIntoView({ behavior: 'smooth', block: 'center' })`);
await record(3600);
await js(`document.getElementById('packName').scrollIntoView({ behavior: 'smooth', block: 'center' })`);
await record(900);
await js(`document.getElementById('packName').select()`);
await record(300);
await type('#packName', 'Figurinhas da Ana');
await record(400);
await js(`document.querySelector('input[name=who][value=some]').click()`);
await record(500);
await type('#numbers', '5511999998888');
await record(500);
await js(`document.querySelector('#form button[type=submit]').scrollIntoView({ behavior: 'smooth', block: 'center' })`);
await record(600);
await js(`document.querySelector('#form button[type=submit]').click()`);
await record(2400);
await js(`window.scrollTo({ top: 0, behavior: 'smooth' })`);
await record(2600);
const fps = Math.round(count / ((Date.now() - started) / 1000));

// Foto da página inteira, já conectada e com a configuração nova.
await js(`document.documentElement.style.overflow = 'hidden'`);
win.setContentSize(WIDTH, await js('document.documentElement.scrollHeight'));
await wait(800);
writeFileSync(join(root, 'docs', 'painel.png'), (await win.webContents.capturePage()).toPNG());

await panel.stop();
win.destroy();

// Quadros → GIF (paleta própria, sem pontilhado: texto nítido e arquivo menor).
execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(fps), '-i', join(frames, 'q%04d.png'),
  '-vf', 'split[a][b];[a]palettegen=stats_mode=diff:max_colors=96[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
  '-loop', '0', join(root, 'docs', 'painel.gif')]);
console.log(`docs/painel.gif: ${readdirSync(frames).length} quadros a ${fps} q/s · docs/painel.png`);
rmSync(frames, { recursive: true, force: true });
rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
app.exit(0);
}
