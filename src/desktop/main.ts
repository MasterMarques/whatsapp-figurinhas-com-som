/**
 * App de desktop (Electron): instalado pelo Setup.exe (Windows) ou pelo AppImage/.deb (Linux).
 *
 * Não abre janela própria: liga o bot em segundo plano, abre o painel no navegador padrão e deixa um
 * ícone na bandeja (perto do relógio) com "Abrir painel" e "Sair". Abrir o programa de novo só reabre
 * o painel. Com "Ligar junto com o computador", ele liga escondido (--oculto) e não abre o navegador.
 */
import { app, Menu, nativeImage, shell, Tray } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { startPanel, type AutoStart, type Panel } from './panel.js';

const HIDDEN_FLAG = '--oculto';
const startedHidden = process.argv.includes(HIDDEN_FLAG);

/** "Ligar junto com o computador": Windows pelo registro de inicialização; Linux pela pasta autostart. */
function autoStart(): AutoStart | undefined {
  if (process.platform === 'win32') {
    return {
      get: () => app.getLoginItemSettings({ args: [HIDDEN_FLAG] }).openAtLogin,
      set: on => app.setLoginItemSettings({ openAtLogin: on, args: [HIDDEN_FLAG] }),
    };
  }
  if (process.platform === 'linux') {
    const file = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'autostart', 'figurinhas-com-som.desktop');
    // No AppImage o executável de verdade é o próprio arquivo .AppImage.
    const exec = process.env.APPIMAGE || process.execPath;
    return {
      get: () => existsSync(file),
      set: on => {
        if (!on) { rmSync(file, { force: true }); return; }
        mkdirSync(join(file, '..'), { recursive: true });
        writeFileSync(file, ['[Desktop Entry]', 'Type=Application', 'Name=Figurinhas com Som',
          `Exec="${exec}" --no-sandbox ${HIDDEN_FLAG}`, 'X-GNOME-Autostart-enabled=true', ''].join('\n'));
      },
    };
  }
  return undefined;
}

if (!app.requestSingleInstanceLock()) {
  // Já está aberto: a outra cópia recebe o "second-instance" e abre o painel.
  app.quit();
} else {
  let panel: Panel | undefined;
  let tray: Tray | undefined;
  let quitting = false;

  const openPanel = () => { if (panel) void shell.openExternal(panel.url); };

  async function quit(): Promise<void> {
    if (quitting) return;
    quitting = true;
    tray?.destroy();
    await panel?.stop().catch(() => {});
    app.exit(0);
  }

  app.on('second-instance', openPanel);
  // Sem janelas, o app continua rodando (só o ícone na bandeja).
  app.on('window-all-closed', () => {});
  app.on('before-quit', event => { if (!quitting) { event.preventDefault(); void quit(); } });

  void app.whenReady().then(async () => {
    const icon = nativeImage.createFromPath(join(app.getAppPath(), 'build', 'icon.png'));
    // FFmpeg embutido no instalador (resources/ffmpeg). Rodando do código, usa vendor/ffmpeg ou o do sistema.
    const ffmpegDir = app.isPackaged
      ? join(process.resourcesPath, 'ffmpeg')
      : join(app.getAppPath(), 'vendor', 'ffmpeg', process.platform);

    panel = await startPanel({
      dataDir: app.getPath('userData'),
      ffmpegDir,
      autoStart: autoStart(),
      onQuit: () => { void quit(); },
    });

    tray = new Tray(icon.resize({ width: process.platform === 'win32' ? 16 : 22 }));
    tray.setToolTip('Figurinhas com Som');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir painel', click: openPanel },
      { type: 'separator' },
      { label: 'Sair (desliga o bot)', click: () => { void quit(); } },
    ]));
    tray.on('click', openPanel);

    if (!startedHidden) openPanel();
  });
}
