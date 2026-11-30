/**
 * Baixa o FFmpeg que vai dentro do instalador (vendor/ffmpeg/<plataforma>/).
 *   node scripts/download-ffmpeg.mjs [win32|linux]   (padrão: a plataforma atual)
 *
 * Fonte: builds GPL do BtbN (https://github.com/BtbN/FFmpeg-Builds), com libwebp, libopus e libx264.
 * O arquivo baixado é conferido pelo SHA-256 publicado na mesma release antes de ser extraído,
 * e o FFmpeg extraído precisa ter os encoders que o bot usa.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RELEASE = 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest';
const BUILDS = {
  // "shared": ffmpeg e ffprobe dividem as mesmas DLLs (metade do tamanho de dois executáveis estáticos).
  win32: { file: 'ffmpeg-master-latest-win64-gpl-shared.zip', exe: '.exe' },
  // Estático: roda em qualquer distribuição, sem depender das bibliotecas do sistema.
  linux: { file: 'ffmpeg-master-latest-linux64-gpl.tar.xz', exe: '' },
};

const platform = process.argv[2] ?? process.platform;
const build = BUILDS[platform];
if (!build) { console.error(`Plataforma sem FFmpeg configurado: ${platform}`); process.exit(1); }

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'vendor', 'ffmpeg', platform);

/** Baixa com até 4 tentativas: o GitHub às vezes devolve um erro passageiro (já veio até "HTTP 618"). */
async function download(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (error) {
      if (attempt >= 4) throw error;
      console.warn(`${error.message}; tentando de novo (${attempt + 1}/4)...`);
      await new Promise(resolve => setTimeout(resolve, attempt * 10_000));
    }
  }
}

const checksums = (await download(`${RELEASE}/checksums.sha256`)).toString('utf8');
const expected = checksums.split('\n').map(l => l.trim().split(/\s+/)).find(([, name]) => name === build.file)?.[0];
if (!expected) throw new Error(`${build.file} não está em checksums.sha256`);

console.log(`Baixando ${build.file}...`);
const archive = await download(`${RELEASE}/${build.file}`);
const actual = createHash('sha256').update(archive).digest('hex');
if (actual !== expected) throw new Error(`SHA-256 não confere: esperado ${expected}, veio ${actual}`);
console.log(`SHA-256 confere (${(archive.length / 1024 / 1024).toFixed(0)} MB).`);

const work = mkdtempSync(join(tmpdir(), 'ffmpeg-'));
try {
  const archivePath = join(work, build.file);
  writeFileSync(archivePath, archive);
  // O tar do Windows 10+ (bsdtar) abre .zip; o do Git/MSYS, que às vezes vem antes no PATH, não. No Linux abre .tar.xz.
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  execFileSync(tar, ['-xf', archivePath, '-C', work], { stdio: 'inherit' });
  const folder = readdirSync(work).find(name => name.startsWith('ffmpeg-') && !name.includes('.'));
  if (!folder) throw new Error('Pasta do FFmpeg não encontrada no arquivo.');

  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  const bin = join(work, folder, 'bin');
  for (const name of readdirSync(bin)) {
    // Só o que o bot usa: ffmpeg, ffprobe e as DLLs (Windows). O ffplay fica de fora.
    if (name.startsWith('ffplay')) continue;
    cpSync(join(bin, name), join(target, name));
  }
  // A licença GPL do FFmpeg precisa acompanhar os binários.
  for (const license of ['LICENSE.txt', 'LICENSE']) {
    if (existsSync(join(work, folder, license))) cpSync(join(work, folder, license), join(target, 'LICENSE-ffmpeg.txt'));
  }
  writeFileSync(join(target, 'ORIGEM.txt'),
    `FFmpeg (GPL) de ${RELEASE}/${build.file}\nSHA-256: ${actual}\nCódigo-fonte: https://github.com/FFmpeg/FFmpeg e https://github.com/BtbN/FFmpeg-Builds\n`);
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (platform === process.platform) {
  const encoders = execFileSync(join(target, `ffmpeg${build.exe}`), ['-hide_banner', '-encoders']).toString();
  for (const encoder of ['libwebp_anim', 'libwebp', 'libopus', 'libx264']) {
    if (!new RegExp(`\\s${encoder}\\s`).test(encoders)) throw new Error(`O FFmpeg baixado não tem o encoder ${encoder}.`);
  }
  execFileSync(join(target, `ffprobe${build.exe}`), ['-version'], { stdio: 'ignore' });
  console.log('FFmpeg e ffprobe funcionando, com libwebp, libopus e libx264.');
}
console.log(`Pronto: ${target}`);
