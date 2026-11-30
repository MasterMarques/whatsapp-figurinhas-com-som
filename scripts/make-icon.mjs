/**
 * Desenha o ícone do app (build/icon.png, 512×512) sem depender de nenhum programa de imagem:
 * uma figurinha branca com a ponta descolando e ondas de som, sobre um quadrado arredondado verde.
 *   node scripts/make-icon.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const S = 512;

// ---------------------------------------------------------------- formas (distância com sinal: < 0 = dentro)
function roundedRect(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
/** Arco grosso: anel de raio `r` e espessura `t`, no setor de ±`span` radianos em volta da direção `dir`. */
function arc(x, y, cx, cy, r, t, dir, span) {
  const dx = x - cx, dy = y - cy;
  let angle = Math.atan2(dy, dx) - dir;
  angle = Math.atan2(Math.sin(angle), Math.cos(angle));
  if (Math.abs(angle) <= span) return Math.abs(Math.hypot(dx, dy) - r) - t / 2;
  // Pontas arredondadas.
  const end = dir + Math.sign(angle) * span;
  return Math.hypot(x - (cx + r * Math.cos(end)), y - (cy + r * Math.sin(end))) - t / 2;
}
/** Lado do ponto em relação à reta a→b (> 0 de um lado, < 0 do outro), em pixels. */
function side(x, y, ax, ay, bx, by) {
  return ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / Math.hypot(bx - ax, by - ay);
}
/** Triângulo: negativo dentro. Cada aresta é orientada para o vértice oposto ficar do lado negativo. */
function triangle(x, y, [a, b, c]) {
  const edge = (p, q, opposite) => {
    const s = Math.sign(side(opposite[0], opposite[1], p[0], p[1], q[0], q[1])) || 1;
    return -s * side(x, y, p[0], p[1], q[0], q[1]);
  };
  return Math.max(edge(a, b, c), edge(b, c, a), edge(c, a, b));
}
const cover = d => Math.min(1, Math.max(0, 0.5 - d));

// ---------------------------------------------------------------- cena
const BG_TOP = [16, 122, 99], BG_BOTTOM = [9, 84, 74], WHITE = [255, 255, 255], FOLD = [204, 228, 221], SHADOW = [0, 0, 0];

// Figurinha: quadrado arredondado; o canto de baixo à direita é cortado pela diagonal do "descolado".
const sticker = { cx: 222, cy: 278, hw: 132, hh: 132, r: 44 };
const corner = [sticker.cx + sticker.hw, sticker.cy + sticker.hh];
const cut = { ax: corner[0] - 100, ay: corner[1], bx: corner[0], by: corner[1] - 100 };   // diagonal do canto descolado
// A aba dobrada é o canto cortado refletido sobre a diagonal.
const flap = [[cut.ax, cut.ay], [cut.bx, cut.by], [cut.ax, cut.by]];
const waves = [{ r: 62, t: 26 }, { r: 112, t: 26 }];  // ondas de som saindo da figurinha
const wave = { cx: 330, cy: 170, dir: -Math.PI / 4, span: 0.7 };

function pixel(x, y) {
  const t = y / S;
  let color = BG_TOP.map((c, i) => c + (BG_BOTTOM[i] - c) * t);
  let alpha = cover(roundedRect(x, y, S / 2, S / 2, 240, 240, 108));
  const blend = (rgb, a) => { color = color.map((c, i) => c + (rgb[i] - c) * a); };

  const body = Math.max(roundedRect(x, y, sticker.cx, sticker.cy, sticker.hw, sticker.hh, sticker.r), side(x, y, cut.ax, cut.ay, cut.bx, cut.by));
  // Sombra suave da figurinha (deslocada para baixo).
  blend(SHADOW, 0.18 * Math.min(1, Math.max(0, (14 - roundedRect(x, y - 10, sticker.cx, sticker.cy, sticker.hw, sticker.hh, sticker.r)) / 28)));
  blend(WHITE, cover(body));
  // Ponta descolada: triângulo dobrado sobre a figurinha.
  blend(SHADOW, 0.22 * cover(triangle(x - 4, y - 4, flap) - 3));
  blend(FOLD, cover(triangle(x, y, flap)));
  // Ondas de som saindo do canto de cima da figurinha.
  for (const w of waves) blend(WHITE, cover(arc(x, y, wave.cx, wave.cy, w.r, w.t, wave.dir, wave.span)));
  return [...color.map(c => Math.round(c)), Math.round(alpha * 255)];
}

// ---------------------------------------------------------------- PNG
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(buf) { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

const raw = Buffer.alloc(S * (S * 4 + 1));
for (let y = 0; y < S; y++) {
  raw[y * (S * 4 + 1)] = 0; // filtro "nenhum"
  for (let x = 0; x < S; x++) {
    // 4 amostras por pixel para bordas lisas.
    const samples = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]].map(([ox, oy]) => pixel(x + ox, y + oy));
    const alpha = samples.reduce((s, p) => s + p[3], 0) / 4;
    const rgb = [0, 1, 2].map(i => alpha ? samples.reduce((s, p) => s + p[i] * p[3], 0) / (alpha * 4) : 0);
    raw.set([...rgb.map(Math.round), Math.round(alpha)], y * (S * 4 + 1) + 1 + x * 4);
  }
}
const header = Buffer.alloc(13);
header.writeUInt32BE(S, 0); header.writeUInt32BE(S, 4);
header[8] = 8; header[9] = 6; // 8 bits, RGBA
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'build', 'icon.png');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, png);
console.log(`Ícone gravado em ${out} (${(png.length / 1024).toFixed(0)} KB).`);
