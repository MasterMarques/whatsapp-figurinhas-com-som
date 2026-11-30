import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizeConfig } from '../src/desktop/config.js';
import { startPanel } from '../src/desktop/panel.js';

const FAKE_BOT = join(import.meta.dirname, 'fixtures', 'fake-bot.mjs');

test('configuração: textos limpos, números só com dígitos e sem repetidos', () => {
  const config = normalizeConfig({ packName: '  Meu\npacote  ', publisher: 42, allowedNumbers: ['55 11 99999-8888', '5511999998888', '123', 'x'] });
  assert.deepEqual(config, { packName: 'Meu pacote', publisher: '', allowedNumbers: ['5511999998888'] });
  assert.equal(normalizeConfig({ packName: '' }).packName, 'Figurinhas com Som');
  assert.equal(normalizeConfig({ packName: 'x'.repeat(200) }).packName.length, 60);
  assert.deepEqual(normalizeConfig('lixo').allowedNumbers, []);
});

async function withPanel(work: (url: string, origin: string, dataDir: string) => Promise<void>) {
  const dataDir = await mkdtemp(join(tmpdir(), 'painel-'));
  const panel = await startPanel({ dataDir, port: 4600 + Math.floor(Math.random() * 300), bot: { script: FAKE_BOT } });
  try { await work(panel.url, panel.url.replace(/\/$/, ''), dataDir); }
  finally { await panel.stop(); await rm(dataDir, { recursive: true, force: true, maxRetries: 5 }); }
}

async function waitFor<T>(read: () => Promise<T>, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 50; i++) {
    const value = await read();
    if (ok(value)) return value;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return read();
}

type State = { phase: string; qrSvg?: string; logs: string[]; config: { packName: string; allowedNumbers: string[] } };
const state = async (url: string) => (await fetch(`${url}api/estado`)).json() as Promise<State>;

test('painel: mostra o QR do bot como SVG e só as linhas do próprio bot no registro', async () => {
  await withPanel(async url => {
    const s = await waitFor(() => state(url), s => !!s.qrSvg && s.logs.length > 0);
    assert.equal(s.phase, 'qr');
    assert.match(s.qrSvg!, /^<svg/);
    assert.equal(s.logs.length, 1);
    assert.match(s.logs[0]!, /^12:34 {2}✓ bot falso ligado .* continuação da linha$/);
    assert.ok(!s.logs.join().includes('secreta'), 'a saída das bibliotecas não pode aparecer');
    const page = await fetch(url);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy') ?? '', /default-src 'self'/);
  });
});

test('painel: recusa outro Host (DNS rebinding), outro site e formulário sem JSON', async () => {
  await withPanel(async (url, origin) => {
    const { request } = await import('node:http');
    // fetch não deixa trocar o Host: usa o http direto.
    const status = await new Promise<number>((resolve, reject) => {
      const u = new URL(`${url}api/estado`);
      request({ host: u.hostname, port: u.port, path: u.pathname, headers: { Host: 'evil.example' } }, res => resolve(res.statusCode!))
        .on('error', reject).end();
    });
    assert.equal(status, 403);
    const post = (headers: Record<string, string>, body = '{}') => fetch(`${url}api/reiniciar`, { method: 'POST', headers, body }).then(r => r.status);
    assert.equal(await post({ 'content-type': 'application/json' }), 403, 'sem Origin');
    assert.equal(await post({ origin: 'http://evil.example', 'content-type': 'application/json' }), 403, 'outro site');
    assert.equal(await post({ origin, 'content-type': 'application/x-www-form-urlencoded' }, 'a=1'), 403, 'formulário');
    assert.equal(await post({ origin, 'content-type': 'application/json' }), 200);
  });
});

test('painel: salvar a configuração grava o arquivo e reinicia o bot com ela', async () => {
  await withPanel(async (url, origin, dataDir) => {
    await waitFor(() => state(url), s => s.logs.length > 0);
    const res = await fetch(`${url}api/config`, {
      method: 'POST', headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ packName: 'Pacote Novo', publisher: '', allowedNumbers: ['5511999998888'] }),
    });
    assert.equal(res.status, 200);
    const saved = JSON.parse(await readFile(join(dataDir, 'config.json'), 'utf8'));
    assert.equal(saved.packName, 'Pacote Novo');
    const s = await waitFor(() => state(url), s => s.logs.some(l => l.includes('Pacote Novo')));
    assert.ok(s.logs.some(l => l.includes('pacote Pacote Novo · números 5511999998888')), s.logs.join('\n'));
  });
});
