/**
 * Ponte entre o bot (src/bot.ts) e o painel do app (src/desktop/panel.ts).
 *
 * O painel roda o bot como processo filho com PANEL=1. Nesse modo o bot não desenha o QR no terminal
 * (não há terminal), manda o QR e o estado da conexão para o painel, e não se atualiza sozinho: no app
 * instalado, a versão nova chega por um instalador novo (a atualização do projeto trocaria arquivos
 * dentro da pasta do programa).
 */

/** Rodando dentro do app (sob o painel)? */
export const underPanel = process.env.PANEL === '1' && typeof process.send === 'function';

export type BotStatus = 'connected' | 'reconnecting' | 'loggedOut' | 'replaced' | 'forbidden' | 'tools';
export type BotEvent = { type: 'qr'; qr: string } | { type: 'status'; status: BotStatus; detail?: string };
export type PanelCommand = { type: 'shutdown' } | { type: 'logout' };

/** Avisa o painel (não faz nada fora do app). */
export function notifyPanel(event: BotEvent): void {
  if (underPanel) process.send!(event);
}

/** Pedidos do painel: desligar (termina o que está em andamento) ou trocar de número (desvincula o aparelho). */
export function listenPanel(handlers: { shutdown(): void; logout(): void }): void {
  if (!underPanel) return;
  process.on('message', (message: Partial<PanelCommand>) => {
    if (message?.type === 'shutdown') handlers.shutdown();
    if (message?.type === 'logout') handlers.logout();
  });
  // Se o app fechar de repente, o bot não fica rodando sozinho, escondido.
  process.on('disconnect', () => handlers.shutdown());
}

/** Resposta ao !atualizar dentro do app. */
export const APP_UPDATE_TEXT = 'Neste app, a versão nova vem por um instalador novo: baixe na página de versões do projeto no GitHub e instale por cima (a conexão e as configurações continuam).';
