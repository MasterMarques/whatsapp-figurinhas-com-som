/**
 * Painel sem o app de desktop: `npm run painel`. Liga o bot em segundo plano e abre o painel no navegador.
 * Os dados (sessão, configuração, pedidos) ficam em ./app-dados (ou em APP_DATA_DIR).
 *   npm run painel                 # abre o navegador
 *   npm run painel -- --sem-navegador
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startPanel } from './panel.js';

export function openInBrowser(url: string): void {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); } catch { /* sem navegador */ }
}

const dataDir = resolve(process.env.APP_DATA_DIR || join(process.cwd(), 'app-dados'));
mkdirSync(dataDir, { recursive: true });

const panel = await startPanel({
  dataDir,
  port: Number(process.env.PANEL_PORT) || undefined,
  log: line => console.log(line),
  onQuit: () => { void panel.stop().then(() => process.exit(0)); },
});
console.log(`Painel do bot: ${panel.url}  (dados em ${dataDir})`);
if (!process.argv.includes('--sem-navegador')) openInBrowser(panel.url);

const stop = () => { void panel.stop().then(() => process.exit(0)); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
