import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Configuração que a pessoa muda pelo painel (fica em config.json na pasta de dados do app). */
export type AppConfig = {
  /** Nome que aparece ao tocar na figurinha. */
  packName: string;
  /** Autor (opcional), mostrado junto do nome. */
  publisher: string;
  /** Números que podem usar o bot (só dígitos, com DDI). Vazio = qualquer pessoa. */
  allowedNumbers: string[];
};

export const DEFAULT_CONFIG: AppConfig = { packName: 'Figurinhas com Som', publisher: '', allowedNumbers: [] };

const MAX_TEXT = 60;
const MAX_NUMBERS = 200;

/** Aceita qualquer coisa (JSON do painel ou do arquivo) e devolve uma configuração válida. */
export function normalizeConfig(input: unknown): AppConfig {
  const data = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const text = (value: unknown, fallback: string) =>
    typeof value === 'string' ? value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_TEXT) : fallback;
  const rawNumbers = Array.isArray(data.allowedNumbers) ? data.allowedNumbers
    : typeof data.allowedNumbers === 'string' ? data.allowedNumbers.split(/[,;\s]+/) : [];
  const numbers = [...new Set(rawNumbers.map(n => String(n).replace(/\D/g, '')).filter(n => n.length >= 8 && n.length <= 15))];
  return {
    packName: text(data.packName, DEFAULT_CONFIG.packName) || DEFAULT_CONFIG.packName,
    publisher: text(data.publisher, DEFAULT_CONFIG.publisher),
    allowedNumbers: numbers.slice(0, MAX_NUMBERS),
  };
}

export async function loadConfig(path: string): Promise<AppConfig> {
  try { return normalizeConfig(JSON.parse(await readFile(path, 'utf8'))); }
  catch { return { ...DEFAULT_CONFIG }; }
}

/** Grava num arquivo temporário e renomeia, para nunca deixar um config.json pela metade. */
export async function saveConfig(path: string, config: AppConfig): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  await writeFile(temp, JSON.stringify(config, null, 2));
  await rename(temp, path);
}

/** Variáveis de ambiente que o bot (src/bot.ts) lê. */
export function botEnv(config: AppConfig): Record<string, string> {
  return {
    STICKER_PACK_NAME: config.packName,
    STICKER_PUBLISHER: config.publisher,
    ALLOWED_NUMBERS: config.allowedNumbers.join(','),
  };
}
