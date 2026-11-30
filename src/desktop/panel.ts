/**
 * Painel do app: roda o bot (src/bot.ts) como processo filho e mostra, numa página local no
 * navegador, o QR de vinculação, o estado da conexão, as configurações e o que o bot está fazendo.
 *
 * Não depende do Electron: o app de desktop (main.ts) só cuida do ícone na bandeja, de abrir o
 * navegador e de ligar com o computador. `npm run painel` usa este mesmo módulo direto no Node.
 */
import { fork, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import type { BotEvent } from './bridge.js';
import { botEnv, loadConfig, normalizeConfig, saveConfig, type AppConfig } from './config.js';
import { PANEL_PAGE } from './panel-page.js';

export type Phase =
  | 'starting'      // bot ligando
  | 'qr'            // esperando escanear o QR
  | 'connected'     // pronto para uso
  | 'reconnecting'  // a conexão caiu e o bot está tentando voltar
  | 'loggedOut'     // o celular desconectou o bot (precisa de QR novo)
  | 'replaced'      // outra cópia abriu a mesma sessão
  | 'forbidden'     // WhatsApp recusou a conexão (403)
  | 'tools'         // FFmpeg ausente ou incompleto
  | 'crashed'       // o bot parou várias vezes seguidas
  | 'stopped';      // desligado pelo painel

export type AutoStart = { get(): boolean; set(on: boolean): void };

export type PanelOptions = {
  /** Pasta onde ficam config.json e a sessão do WhatsApp. */
  dataDir: string;
  /** Porta preferida da página; se estiver ocupada, tenta as seguintes. */
  port?: number;
  /** Pasta com ffmpeg/ffprobe embutidos. Sem ela, usa os do sistema (PATH). */
  ffmpegDir?: string;
  /** "Ligar junto com o computador" (só no app de desktop). */
  autoStart?: AutoStart;
  /** Chamado quando a pessoa clica em "Desligar o bot" (depois que o bot já saiu). */
  onQuit?: () => void;
  /** Recebe cada linha do registro (para mostrar no terminal em desenvolvimento). */
  log?: (line: string) => void;
  /** Outro script no lugar do bot (testes usam um bot falso, sem WhatsApp). */
  bot?: { script: string; execArgv?: string[] };
};

export type Panel = { url: string; port: number; stop(): Promise<void> };

const MAX_LOG_LINES = 80;
const CRASH_LIMIT = 5;

/** Onde está o bot: `bot.ts` (desenvolvimento, via tsx) ou `bot.js` (compilado, no app instalado). */
function botEntry(): { script: string; execArgv: string[] } {
  const here = fileURLToPath(import.meta.url);
  const ext = here.endsWith('.ts') ? '.ts' : '.js';
  // O tsx é resolvido a partir daqui (o bot roda com a pasta de dados como diretório atual, sem node_modules).
  return { script: join(dirname(here), '..', `bot${ext}`), execArgv: ext === '.ts' ? ['--import', import.meta.resolve('tsx')] : [] };
}

function toolPaths(ffmpegDir?: string): Record<string, string> {
  if (!ffmpegDir) return {};
  const exe = process.platform === 'win32' ? '.exe' : '';
  const ffmpeg = join(ffmpegDir, `ffmpeg${exe}`), ffprobe = join(ffmpegDir, `ffprobe${exe}`);
  return existsSync(ffmpeg) && existsSync(ffprobe) ? { FFMPEG_PATH: ffmpeg, FFPROBE_PATH: ffprobe } : {};
}

export async function startPanel(options: PanelOptions): Promise<Panel> {
  const configPath = join(options.dataDir, 'config.json');
  const authDir = join(options.dataDir, 'sessao');
  const botDataDir = join(options.dataDir, 'dados');
  let config = await loadConfig(configPath);

  let phase: Phase = 'starting';
  let qr: string | undefined;
  let qrSvg: string | undefined;
  let detail: string | undefined;
  const logs: string[] = [];
  let child: ChildProcess | undefined;
  let expectedExit = false;
  let crashes = 0;
  let startedAt = 0;
  let restartTimer: NodeJS.Timeout | undefined;
  /** Painel encerrando (Sair/Desligar): nada religa o bot depois disso. */
  let closing = false;

  const addLog = (line: string) => {
    logs.push(line);
    if (logs.length > MAX_LOG_LINES) logs.shift();
    options.log?.(line);
  };
  /** Mesmo formato das linhas do bot: "16:33  · texto". */
  const stamp = (text: string) => `${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}  · ${text}`;

  // ------------------------------------------------------------ processo do bot

  function onBotEvent(event: BotEvent): void {
    if (event.type === 'qr') {
      qr = event.qr;
      qrSvg = undefined;
      phase = 'qr';
      QRCode.toString(event.qr, { type: 'svg', margin: 1, errorCorrectionLevel: 'L' })
        .then(svg => { if (qr === event.qr) qrSvg = svg; }, () => {});
      return;
    }
    qr = qrSvg = undefined;
    phase = event.status;
    detail = event.detail;
    if (event.status === 'connected') crashes = 0;
  }

  function startBot(): void {
    clearTimeout(restartTimer);
    if (child || closing) return;
    const { script, execArgv = [] } = options.bot ?? botEntry();
    phase = 'starting';
    detail = undefined;
    expectedExit = false;
    startedAt = Date.now();
    const proc = fork(script, [], {
      execArgv,
      cwd: options.dataDir,
      // ELECTRON_RUN_AS_NODE: no app instalado o "node" é o próprio Electron, rodando como Node puro.
      env: {
        ...process.env, ELECTRON_RUN_AS_NODE: '1', PANEL: '1', NO_COLOR: '1',
        // No app, a versão nova vem pelo instalador: a atualização do projeto trocaria arquivos dentro da pasta do programa.
        AUTO_UPDATE: 'false',
        AUTH_DIR: authDir, DATA_DIR: botDataDir, ...botEnv(config), ...toolPaths(options.ffmpegDir),
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      windowsHide: true,
    });
    child = proc;
    proc.on('message', message => onBotEvent(message as BotEvent));
    // Só as linhas de acontecimento do próprio bot ("  16:33  ✓ texto"). Bibliotecas às vezes imprimem
    // chaves de criptografia no console, e isso não pode aparecer no painel.
    // Linhas compridas chegam quebradas: as continuações vêm recuadas 11 espaços e são juntadas à anterior.
    for (const stream of [proc.stdout, proc.stderr]) {
      if (!stream) continue;
      let continuing = false;
      createInterface({ input: stream }).on('line', line => {
        if (/^ {2}\d{2}:\d{2} {2}\S/.test(line)) { addLog(line.trim()); continuing = true; }
        else if (continuing && /^ {11}\S/.test(line) && logs.length) logs[logs.length - 1] += ` ${line.trim()}`;
        else continuing = false;
      });
    }
    proc.on('exit', code => {
      if (child === proc) child = undefined;
      if (expectedExit) return;
      // Fim já explicado pelo próprio bot (celular desconectou, outra cópia, 403, FFmpeg): espera a pessoa agir.
      if (['loggedOut', 'replaced', 'forbidden', 'tools'].includes(phase)) return;
      crashes = Date.now() - startedAt < 60_000 ? crashes + 1 : 1;
      addLog(stamp(`o bot parou (código ${code ?? '?'})`));
      if (crashes >= CRASH_LIMIT) { phase = 'crashed'; return; }
      phase = 'reconnecting';
      restartTimer = setTimeout(startBot, 3_000 * crashes);
    });
    proc.on('error', error => addLog(stamp(`não consegui iniciar o bot: ${error.message}`)));
  }

  /** Pede para o bot sair (termina o pedido em andamento) e espera; força depois de 20 s. */
  async function stopBot(kind: 'shutdown' | 'logout' = 'shutdown'): Promise<void> {
    clearTimeout(restartTimer);
    const proc = child;
    if (!proc) return;
    expectedExit = true;
    const exited = new Promise<void>(resolve => proc.once('exit', () => resolve()));
    if (proc.connected) proc.send({ type: kind });
    else proc.kill();
    const timer = setTimeout(() => proc.kill('SIGKILL'), 20_000);
    await exited;
    clearTimeout(timer);
    if (child === proc) child = undefined;
  }

  async function restartBot(): Promise<void> {
    await stopBot();
    crashes = 0;
    startBot();
  }

  /** "Trocar de número" / "Conectar de novo": desvincula (se der), apaga a sessão e mostra um QR novo. */
  async function freshLogin(): Promise<void> {
    await stopBot(phase === 'connected' ? 'logout' : 'shutdown');
    await rm(authDir, { recursive: true, force: true, maxRetries: 3 });
    addLog(stamp('sessão apagada · escaneie o QR novo'));
    crashes = 0;
    startBot();
  }

  // ------------------------------------------------------------ página

  let port = options.port ?? 3999;
  const allowedHosts = () => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

  /**
   * Só aceita a página aberta neste computador pelo próprio endereço do painel. O Host barra
   * "DNS rebinding" (um site se passando por localhost para ler o QR e roubar a conta), e o
   * Origin barra outro site mandando o navegador clicar nos botões por você.
   */
  function trusted(req: IncomingMessage, mutating: boolean): boolean {
    if (!allowedHosts().has(req.headers.host ?? '')) return false;
    if (!mutating) return true;
    const origin = req.headers.origin;
    if (!origin || !allowedHosts().has(origin.replace(/^http:\/\//, ''))) return false;
    return (req.headers['content-type'] ?? '').startsWith('application/json');
  }

  function send(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  }

  async function readJson(req: IncomingMessage): Promise<unknown> {
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > 64 * 1024) throw new Error('grande demais');
      chunks.push(chunk as Buffer);
    }
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
  }

  const state = () => ({
    phase, detail, qrSvg: phase === 'qr' ? qrSvg : undefined, logs,
    config, autoStart: options.autoStart ? options.autoStart.get() : null,
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const mutating = req.method === 'POST';
    if (!trusted(req, mutating)) { res.writeHead(403).end('Acesso negado.'); return; }

    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
        'content-security-policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:",
        'x-frame-options': 'DENY',
      });
      res.end(PANEL_PAGE);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/estado') { send(res, 200, state()); return; }
    if (!mutating) { res.writeHead(404).end(); return; }

    const body = await readJson(req).catch(() => undefined);
    if (body === undefined) { send(res, 400, { erro: 'Pedido inválido.' }); return; }
    switch (url.pathname) {
      case '/api/config': {
        const data = body as Record<string, unknown>;
        config = normalizeConfig(data);
        await saveConfig(configPath, config);
        if (options.autoStart && typeof data.autoStart === 'boolean') options.autoStart.set(data.autoStart);
        addLog(stamp('configurações salvas · reiniciando o bot'));
        send(res, 200, state());
        void restartBot();
        return;
      }
      case '/api/reiniciar': send(res, 200, { ok: true }); void restartBot(); return;
      case '/api/novo-qr': send(res, 200, { ok: true }); void freshLogin(); return;
      case '/api/desligar': {
        send(res, 200, { ok: true });
        closing = true;
        await stopBot();
        phase = 'stopped';
        options.onQuit?.();
        return;
      }
      default: res.writeHead(404).end();
    }
  }

  const server: Server = createServer((req, res) => {
    handle(req, res).catch(error => {
      addLog(stamp(`erro no painel: ${error instanceof Error ? error.message : error}`));
      if (!res.headersSent) send(res, 500, { erro: 'Erro interno.' });
    });
  });

  // Porta ocupada (outro programa)? Tenta as próximas.
  for (let attempt = 0; ; attempt++) {
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => { server.off('error', reject); resolve(); });
      });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE' || attempt >= 20) throw error;
      port++;
    }
  }

  startBot();
  return {
    url: `http://127.0.0.1:${port}/`,
    port,
    async stop() {
      closing = true;
      await stopBot();
      // O navegador mantém conexões abertas (keep-alive) enquanto a página está aberta; sem fechá-las,
      // o close() esperaria para sempre e o app não sairia.
      const closed = new Promise<void>(resolve => server.close(() => resolve()));
      server.closeAllConnections();
      await closed;
    },
  };
}
