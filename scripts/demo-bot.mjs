// Bot de DEMONSTRAÇÃO para as imagens do README (scripts/capturas.mjs). Não conecta no WhatsApp:
// mostra um QR falso (não serve para conectar), "conecta" depois de alguns segundos e escreve pedidos
// fictícios no registro, no mesmo formato do bot de verdade. Na primeira vez espera o QR; depois de
// reiniciado pelo painel (ao salvar a configuração), já volta conectado.
import { existsSync, writeFileSync } from 'node:fs';

const CONNECTED_FLAG = 'demo-conectado';
const time = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const line = (symbol, text) => console.log(`  ${time()}  ${symbol} ${text}`);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

process.on('message', message => { if (message?.type === 'shutdown' || message?.type === 'logout') process.exit(0); });
process.on('disconnect', () => process.exit(0));

const pack = process.env.STICKER_PACK_NAME;
if (existsSync(CONNECTED_FLAG)) {
  process.send({ type: 'status', status: 'connected' });
  line('●', `bot iniciado · ouvindo comandos · pacote "${pack}"`);
} else {
  process.send({ type: 'qr', qr: 'DEMONSTRACAO-figurinhas-com-som-este-qr-nao-conecta-em-nada' });
  await wait(Number(process.env.DEMO_QR_MS) || 3500);
  writeFileSync(CONNECTED_FLAG, '');
  process.send({ type: 'status', status: 'connected' });
  line('●', 'bot iniciado · ouvindo comandos');
  const requests = [
    ['✓', 'Ana usou !som', 'com som · vídeo de 6 s · 3,8 s'],
    ['✓', 'Bruno (Grupo da Família) usou !som', 'com som · link TikTok · 5,1 s'],
    ['✓', 'Carla usou !som', 'com som · foto + áudio · 2,9 s'],
    ['✓', 'Davi usou !fig', 'foto · 0,6 s'],
  ];
  for (const [symbol, text, detail] of requests) {
    await wait(900);
    line(symbol, `${text}  ${detail}`);
  }
}
setInterval(() => {}, 1000);
