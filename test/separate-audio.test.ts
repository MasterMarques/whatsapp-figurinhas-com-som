import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { WAMessage } from '@whiskeysockets/baileys';
import { createAnimatedSticker, MAX_SOUND_BYTES, MAX_SOUND_SECONDS } from '../src/convert.js';
import { ConversionError, ffmpeg, withTempDir } from '../src/ffmpeg.js';
import { combineWithAudio, findAudio, WaitingParts } from '../src/separate-audio.js';
import { inspectWebp } from '../src/webp.js';
import { syntheticImage, syntheticVideo } from './helpers.js';

/** Áudio de teste: tom de 440 Hz em Ogg/Opus (o formato das mensagens de voz) ou MP3. */
async function syntheticAudio(seconds: number, format: 'ogg' | 'mp3' = 'ogg'): Promise<Buffer> {
  return withTempDir(async dir => {
    const out = join(dir, `a.${format}`);
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`,
      ...(format === 'ogg' ? ['-c:a', 'libopus'] : []), out], 60_000);
    return readFile(out);
  });
}

/** GIF animado de teste (sem áudio). */
async function syntheticGif(seconds: number): Promise<Buffer> {
  return withTempDir(async dir => {
    const out = join(dir, 'g.gif');
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=240x180:rate=10:duration=${seconds}`, out], 60_000);
    return readFile(out);
  });
}

/** Monta a figurinha como o bot faz: junta, depois converte com áudio. */
async function soundSticker(visual: Buffer, kind: 'image' | 'video', audio: Buffer) {
  const joined = await combineWithAudio(visual, kind, audio);
  const result = await createAnimatedSticker(joined.video, { withAudio: true, still: kind === 'image', maxSeconds: joined.seconds });
  return { joined, result, webp: inspectWebp(result.sticker) };
}

// ---------------------------------------------------------------- conversão

test('foto + áudio vira figurinha animada com som, com a duração do áudio', async () => {
  const { joined, result, webp } = await soundSticker(await syntheticImage(), 'image', await syntheticAudio(3));
  assert.equal(joined.trimmed, false);
  assert.ok(webp.animated && webp.frames >= 2, `quadros ${webp.frames}`);
  assert.equal(webp.width, 512);
  assert.ok(Math.abs(result.durationMs - 3000) < 250, `duração ${result.durationMs}`);
  assert.ok(result.audio, String(result.audioError));
  assert.equal(result.audioSilent, false);
});

test('GIF curto se repete até o áudio acabar (áudio em MP3)', async () => {
  const { result } = await soundSticker(await syntheticGif(1), 'video', await syntheticAudio(3, 'mp3'));
  assert.ok(Math.abs(result.durationMs - 3000) < 250, `duração ${result.durationMs}`);
  assert.ok(result.audio, String(result.audioError));
});

test('vídeo + áudio separado: o som do vídeo é trocado e a duração segue o áudio', async () => {
  const { result } = await soundSticker(await syntheticVideo(5, 'mudo'), 'video', await syntheticAudio(2));
  assert.ok(Math.abs(result.durationMs - 2000) < 250, `duração ${result.durationMs}`);
  assert.equal(result.audioSilent, false, 'deveria usar o áudio separado, não o mudo do vídeo');
});

test(`áudio mais longo que ${MAX_SOUND_SECONDS} s é cortado e avisado`, async () => {
  const { joined, result } = await soundSticker(await syntheticImage(), 'image', await syntheticAudio(MAX_SOUND_SECONDS + 2));
  assert.equal(joined.trimmed, true);
  assert.ok(Math.abs(result.durationMs - MAX_SOUND_SECONDS * 1000) < 300, `duração ${result.durationMs}`);
  assert.ok(result.sticker.length <= MAX_SOUND_BYTES);
});

test('"áudio" sem som de verdade vira erro amigável', async () => {
  await assert.rejects(combineWithAudio(await syntheticImage(), 'image', await syntheticImage()), ConversionError);
  await assert.rejects(combineWithAudio(await syntheticImage(), 'image', Buffer.alloc(0)), /vazio/);
});

// ---------------------------------------------------------------- achar as partes

const JID = 'x@s.whatsapp.net';
const photo = (id: string, caption = '!som', contextInfo?: object) =>
  ({ key: { id, remoteJid: JID }, message: { imageMessage: { caption, fileLength: 1000, contextInfo } } }) as WAMessage;
const voice = (id: string) => ({ key: { id, remoteJid: JID }, message: { audioMessage: { ptt: true, fileLength: 5000 } } }) as WAMessage;
const quotingAudio = { stanzaId: 'AUDIO', quotedMessage: { audioMessage: { ptt: true, fileLength: 5000 } } };

test('acha o áudio respondido e o áudio mandado como documento', () => {
  const audio = findAudio(photo('F', '!som', quotingAudio));
  assert.equal(audio?.message.key.id, 'AUDIO');
  assert.equal(audio?.fileLength, 5000);
  const doc = { key: { id: 'H' }, message: { documentMessage: { mimetype: 'audio/mpeg' } } } as WAMessage;
  assert.ok(findAudio(doc, false));
  const text = { key: { id: 'I', remoteJid: JID }, message: { extendedTextMessage: { text: 'oi', contextInfo: quotingAudio } } } as WAMessage;
  assert.ok(findAudio(text));
  assert.equal(findAudio(text, false), undefined, 'sem olhar a citada, uma resposta de texto não é um áudio');
});

test('foto com !som respondendo a um áudio junta na hora', () => {
  const plan = new WaitingParts().plan('dono', '!som', photo('F', '!som', quotingAudio));
  assert.equal(plan?.kind, 'join');
  assert.equal(plan?.kind === 'join' && plan.parts.audio.key.id, 'AUDIO');
  assert.equal(plan?.kind === 'join' && plan.parts.visual.key.id, 'F');
});

test('foto com !som espera o áudio; a próxima mensagem de áudio da pessoa completa', () => {
  const waiting = new WaitingParts();
  const plan = waiting.plan('dono', '!som inteiro', photo('F'));
  assert.equal(plan?.kind, 'wait');
  assert.ok(waiting.has('dono'));
  assert.equal(waiting.complete('dono', photo('G', '')), undefined, 'outra foto não completa');
  assert.equal(waiting.complete('outra pessoa', voice('V')), undefined);
  const done = waiting.complete('dono', voice('V'));
  assert.equal(done?.text, '!som inteiro');
  assert.equal(done?.parts.visual.key.id, 'F');
  assert.equal(done?.parts.audio.key.id, 'V');
  assert.equal(waiting.has('dono'), false);
});

test('!som respondendo a um áudio espera a imagem (foto ou link)', () => {
  const waiting = new WaitingParts();
  const ask = { key: { id: 'T', remoteJid: JID }, message: { extendedTextMessage: { text: '!som', contextInfo: quotingAudio } } } as WAMessage;
  assert.equal(waiting.plan('dono', '!som', ask)?.kind, 'wait');
  const link = { key: { id: 'L', remoteJid: JID }, message: { conversation: 'https://youtu.be/dQw4w9WgXcQ' } } as WAMessage;
  const done = waiting.complete('dono', link);
  assert.equal(done?.parts.visual.key.id, 'L');
  assert.equal(done?.parts.audio.key.id, 'AUDIO');
});

test('vídeo com !som sem áudio separado segue o caminho normal', () => {
  const video = { key: { id: 'V', remoteJid: JID }, message: { videoMessage: { caption: '!som', fileLength: 1000 } } } as WAMessage;
  assert.equal(new WaitingParts().plan('dono', '!som', video), undefined);
});
