/**
 * Figurinha com som a partir de partes separadas: uma foto, GIF ou vídeo (ou um link) + um áudio
 * mandado à parte (mensagem de voz ou arquivo de áudio).
 *
 * Jeitos de pedir (todos com !som):
 * - foto/GIF com a legenda !som → o bot pede o áudio, e a próxima mensagem de áudio da pessoa completa o pedido;
 * - foto/GIF/vídeo com a legenda !som respondendo a um áudio → junta na hora (no vídeo, o som é trocado);
 * - !som respondendo a um áudio → o bot pede a imagem, e a próxima foto/GIF/vídeo/link da pessoa completa.
 *
 * A figurinha dura o tempo do áudio (até MAX_SOUND_SECONDS); GIF e vídeo se repetem até o áudio acabar.
 * Fica num arquivo próprio (com poucos ganchos no bot.ts) para ser fácil trazer as atualizações do projeto original.
 */
import { normalizeMessageContent, type proto, type WAMessage } from '@whiskeysockets/baileys';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { findMedia, findMessageLink, messageText, type MediaSource } from './commands.js';
import { MAX_INPUT_BYTES, MAX_SOUND_SECONDS, STICKER_SIZE } from './convert.js';
import { ConversionError, ffmpeg, probe, ToolError, withTempDir } from './ffmpeg.js';
import { findLink } from './link-download.js';

/** Quanto tempo o bot espera a segunda parte. */
export const WAIT_MS = 2 * 60_000;

export type AudioSource = { message: WAMessage; fileLength: number };

/** As duas mensagens que formam a figurinha: a da imagem (ou link) e a do áudio. Vão junto do pedido na fila. */
export type SoundParts = { visual: WAMessage; audio: WAMessage };

// ---------------------------------------------------------------- achar o áudio

function audioOf(content: proto.IMessage | undefined): number | undefined {
  if (content?.audioMessage) return Number(content.audioMessage.fileLength ?? 0);
  const doc = content?.documentMessage;
  if (doc && (doc.mimetype ?? '').startsWith('audio/')) return Number(doc.fileLength ?? 0);
  return undefined;
}

function contextOf(content: proto.IMessage | undefined) {
  return content?.extendedTextMessage?.contextInfo ?? content?.imageMessage?.contextInfo ?? content?.videoMessage?.contextInfo
    ?? content?.documentMessage?.contextInfo ?? content?.audioMessage?.contextInfo;
}

/** Áudio da própria mensagem ou (com `withQuoted`) da mensagem citada. */
export function findAudio(message: WAMessage, withQuoted = true): AudioSource | undefined {
  const content = normalizeMessageContent(message.message);
  const own = audioOf(content);
  if (own !== undefined) return { message, fileLength: own };
  if (!withQuoted) return undefined;
  const context = contextOf(content);
  const quotedContent = normalizeMessageContent(context?.quotedMessage);
  const quoted = audioOf(quotedContent);
  if (quoted === undefined || !context?.stanzaId) return undefined;
  return {
    fileLength: quoted,
    message: { key: { remoteJid: message.key.remoteJid, id: context.stanzaId, participant: context.participant ?? undefined }, message: quotedContent },
  };
}

/** Foto, GIF ou vídeo só da própria mensagem (a segunda parte não vale como resposta a outra mensagem). */
function ownMedia(message: WAMessage): MediaSource | undefined {
  const media = findMedia(message);
  return media?.message === message ? media : undefined;
}

// ---------------------------------------------------------------- pedidos em espera

type Waiting = { text: string; expires: number } & ({ visual: WAMessage; audio?: undefined } | { audio: WAMessage; visual?: undefined });

export type SplitPlan =
  /** Tem as duas partes: vai para a fila. */
  | { kind: 'join'; parts: SoundParts }
  /** Só uma parte: fica esperando a outra; responder com `reply`. */
  | { kind: 'wait'; reply: string };

/** Espera da segunda parte, por pessoa e conversa. Só na memória: some se o bot reiniciar. */
export class WaitingParts {
  private readonly waiting = new Map<string, Waiting>();

  /**
   * Decide o que fazer com um !som. `undefined` = não é caso de áudio separado (segue o caminho normal:
   * vídeo com som próprio, link, etc.).
   */
  plan(owner: string, text: string, message: WAMessage): SplitPlan | undefined {
    const media = findMedia(message);
    const visual = media ? media.message : findMessageLink(message) ? message : undefined;
    const audio = findAudio(message);
    if (audio && visual) return { kind: 'join', parts: { visual, audio: audio.message } };
    if (audio) {
      this.waiting.set(owner, { text, audio: audio.message, expires: Date.now() + WAIT_MS });
      return { kind: 'wait', reply: 'Agora mande a foto, GIF ou vídeo (ou um link) para juntar com esse áudio. Tem 2 minutos.' };
    }
    if (media && (media.kind === 'image' || media.gif)) {
      this.waiting.set(owner, { text, visual: media.message, expires: Date.now() + WAIT_MS });
      return {
        kind: 'wait',
        reply: `Agora mande o áudio (pode gravar ou mandar um arquivo) para juntar com ${media.kind === 'image' ? 'essa foto' : 'esse GIF'}. ` +
          'Tem 2 minutos. Se quiser sem som, use *!fig*.',
      };
    }
    return undefined;
  }

  /** Alguém está esperando a segunda parte desta pessoa? */
  has(owner: string): boolean {
    const waiting = this.waiting.get(owner);
    if (waiting && waiting.expires < Date.now()) this.waiting.delete(owner);
    return this.waiting.has(owner);
  }

  /** A mensagem (sem comando) é a parte que faltava? Devolve o pedido completo e tira da espera. */
  complete(owner: string, message: WAMessage): { text: string; parts: SoundParts } | undefined {
    if (!this.has(owner)) return undefined;
    const waiting = this.waiting.get(owner)!;
    let parts: SoundParts | undefined;
    if (waiting.visual) {
      const audio = findAudio(message, false);
      if (audio) parts = { visual: waiting.visual, audio: audio.message };
    } else {
      const own = ownMedia(message);
      const link = own ? undefined : findLink(messageText(normalizeMessageContent(message.message)));
      if (own || link) parts = { visual: own ? own.message : message, audio: waiting.audio };
    }
    if (!parts) return undefined;
    this.waiting.delete(owner);
    return { text: waiting.text, parts };
  }

  /** Um comando novo da mesma pessoa cancela a espera. */
  clear(owner: string): void { this.waiting.delete(owner); }
}

// ---------------------------------------------------------------- juntar imagem + áudio

/**
 * Foto, GIF ou vídeo + áudio → um vídeo curto (MKV) com os dois juntos, pronto para `createAnimatedSticker`.
 * A duração é a do áudio (até MAX_SOUND_SECONDS): a foto fica parada esse tempo todo e GIF/vídeo se repetem
 * até o áudio acabar. O som original do vídeo é trocado pelo áudio mandado.
 */
export async function combineWithAudio(visual: Buffer, kind: 'image' | 'video', audio: Buffer):
  Promise<{ video: Buffer; seconds: number; trimmed: boolean }> {
  if (!visual.length) throw new ConversionError('O arquivo veio vazio.', 'VAZIO');
  if (!audio.length) throw new ConversionError('O áudio veio vazio.', 'VAZIO');
  if (visual.length > MAX_INPUT_BYTES || audio.length > MAX_INPUT_BYTES) throw new ConversionError('O arquivo passa de 16 MB.', 'GRANDE');
  return withTempDir(async dir => {
    const visualPath = join(dir, 'visual'), audioPath = join(dir, 'audio'), output = join(dir, 'junto.mkv');
    await Promise.all([writeFile(visualPath, visual), writeFile(audioPath, audio)]);
    const [visualInfo, audioInfo] = await Promise.all([probe(visualPath), probe(audioPath)]);
    if (!visualInfo.hasVideo) throw new ConversionError(kind === 'image' ? 'Não encontrei uma imagem nesse arquivo.' : 'Não encontrei vídeo nesse arquivo.', 'SEM-VIDEO');
    if (!audioInfo.hasAudio) throw new ConversionError('Não encontrei som nesse áudio.', 'AUDIO');
    const audioSeconds = audioInfo.durationSec ?? MAX_SOUND_SECONDS;
    const seconds = Math.min(MAX_SOUND_SECONDS, audioSeconds);
    if (seconds < 0.3) throw new ConversionError('O áudio é curto demais.', 'AUDIO');
    const S = STICKER_SIZE;
    const visualInput = kind === 'image' ? ['-loop', '1', '-framerate', '10', '-i', visualPath] : ['-stream_loop', '-1', '-i', visualPath];
    await ffmpeg(['-loglevel', 'error', ...visualInput, '-i', audioPath, '-t', seconds.toFixed(3),
      '-map', '0:v:0', '-map', '1:a:0', '-sn', '-dn',
      // Reduz para perto de 512 px já aqui (o enquadramento final é feito depois) e limita os quadros por segundo.
      '-vf', `fps=${kind === 'image' ? 10 : 15},scale=${S}:${S}:force_original_aspect_ratio=increase:force_divisible_by=2:flags=lanczos,setsar=1`,
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '10', '-pix_fmt', 'yuv444p',
      '-c:a', 'flac', '-ac', '1', '-ar', '48000', output], 120_000)
      .catch((error: unknown) => {
        throw error instanceof ToolError && !/não foi encontrado/.test(error.message)
          ? new ConversionError('Não consegui juntar a imagem com o áudio. Algum dos arquivos pode estar corrompido.', 'CONVERSAO') : error;
      });
    return { video: await readFile(output), seconds, trimmed: audioSeconds > MAX_SOUND_SECONDS + 0.05 };
  });
}
