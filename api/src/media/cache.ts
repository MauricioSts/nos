// Cache em RAM das imagens (full/thumb): a galeria e a retrospectiva pedem centenas de arquivos pequenos
// e eles nunca mudam (a URL leva o hash). LRU por bytes; o tamanho vem de MEDIA_CACHE_MB.
import { readFile } from 'node:fs/promises';

let budget = 256 * 1024 * 1024;
let used = 0;
const entries = new Map<string, Buffer>();
/** arquivos maiores que isso não entram (não deixa um só item expulsar a galeria inteira) */
const MAX_ENTRY = 8 * 1024 * 1024;

export function configureMediaCache(bytes: number): void {
  budget = Math.max(0, bytes);
  trim();
}

function trim() {
  for (const [key, buf] of entries) {
    if (used <= budget) break;
    entries.delete(key);
    used -= buf.length;
  }
}

/** Lê do cache ou do disco (e guarda). Lança o erro do fs se o arquivo não existir. */
export async function readCached(path: string): Promise<Buffer> {
  const hit = entries.get(path);
  if (hit) {
    // reinsere no fim = mais recente
    entries.delete(path);
    entries.set(path, hit);
    return hit;
  }
  const buf = await readFile(path);
  if (budget > 0 && buf.length <= MAX_ENTRY) {
    entries.set(path, buf);
    used += buf.length;
    trim();
  }
  return buf;
}

export function evictCached(path: string): void {
  const buf = entries.get(path);
  if (!buf) return;
  entries.delete(path);
  used -= buf.length;
}

export const mediaCacheStats = () => ({ entries: entries.size, bytes: used, budget });
