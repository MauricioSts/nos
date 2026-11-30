// Pipeline de fotos: detecta o formato pelos magic bytes, corrige a orientação (EXIF),
// remove metadados e grava duas variantes WebP (full 1600px / thumb 480px) por foto.
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import convertHeic from 'heic-convert';
import sharp from 'sharp';
import { validation } from '../errors.js';

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_PHOTOS_PER_MEMORY = 10;
const FULL_MAX = 1600;
const THUMB_MAX = 480;
const MAX_PIXELS = 100_000_000;

export type Variant = 'full' | 'thumb';
export type ImageKind = 'jpeg' | 'png' | 'webp' | 'gif' | 'heic' | 'avif';

export interface InputFile {
  buffer: Buffer;
  filename: string;
}

export interface ProcessedPhoto {
  id: string;
  width: number;
  height: number;
  hash: string;
  files: string[];
}

sharp.concurrency(2);

const HEIC_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);
const AVIF_BRANDS = new Set(['avif', 'avis']);

export function detectKind(buf: Buffer): ImageKind | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'gif';
  if (buf.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buf.toString('ascii', 8, 12);
    if (AVIF_BRANDS.has(brand)) return 'avif';
    if (HEIC_BRANDS.has(brand)) return 'heic';
  }
  return null;
}

const NOT_IMAGE = 'Só dá pra enviar fotos (JPEG, PNG, WebP, HEIC).';

/** Garante que todos os arquivos são imagens suportadas (pelo conteúdo, não pelo mime). */
export function assertImages(files: InputFile[]): ImageKind[] {
  return files.map((f) => {
    const kind = detectKind(f.buffer);
    if (!kind) {
      const msg = `"${f.filename || 'arquivo'}" não é uma foto válida. ${NOT_IMAGE}`;
      throw validation(msg, { photos: msg });
    }
    return kind;
  });
}

export const photoDir = (mediaDir: string, coupleId: string) => join(mediaDir, coupleId);
export const photoPath = (mediaDir: string, coupleId: string, photoId: string, variant: Variant) =>
  join(photoDir(mediaDir, coupleId), `${photoId}-${variant}.webp`);
export const filesOfPhoto = (mediaDir: string, coupleId: string, photoId: string) => [
  photoPath(mediaDir, coupleId, photoId, 'full'),
  photoPath(mediaDir, coupleId, photoId, 'thumb'),
];

export async function removeFiles(paths: string[]): Promise<void> {
  await Promise.all(paths.map((p) => rm(p, { force: true }).catch(() => undefined)));
}

// Fila global: no máximo 2 fotos processando ao mesmo tempo no processo inteiro.
const MAX_PARALLEL = 2;
let running = 0;
const waiting: (() => void)[] = [];
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

async function decodable(input: Buffer, kind: ImageKind): Promise<Buffer> {
  if (kind !== 'heic') return input;
  // Os binários do sharp não trazem decoder HEVC: tenta direto e, se falhar, converte com libheif (wasm).
  try {
    await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata().then((m) => {
      if (!m.width) throw new Error('sem dimensões');
    });
    await sharp(input).rotate().resize(8).toBuffer();
    return input;
  } catch {
    const out = await convertHeic({ buffer: input, format: 'JPEG', quality: 0.92 });
    return Buffer.from(out instanceof ArrayBuffer ? new Uint8Array(out) : out);
  }
}

async function processOne(file: InputFile, kind: ImageKind, dir: string, id: string): Promise<ProcessedPhoto> {
  let source: Buffer;
  try {
    source = await decodable(file.buffer, kind);
  } catch {
    const msg = `Não deu pra ler "${file.filename || 'a foto'}".`;
    throw validation(msg, { photos: msg });
  }
  const base = () => sharp(source, { limitInputPixels: MAX_PIXELS, animated: false }).rotate();
  let full: { data: Buffer; info: sharp.OutputInfo };
  let thumb: Buffer;
  try {
    full = await base()
      .resize(FULL_MAX, FULL_MAX, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    thumb = await base()
      .resize(THUMB_MAX, THUMB_MAX, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 74 })
      .toBuffer();
  } catch {
    const msg = `Não deu pra ler "${file.filename || 'a foto'}".`;
    throw validation(msg, { photos: msg });
  }
  const fullPath = join(dir, `${id}-full.webp`);
  const thumbPath = join(dir, `${id}-thumb.webp`);
  await writeFile(fullPath, full.data, { mode: 0o640 });
  await writeFile(thumbPath, thumb, { mode: 0o640 });
  return {
    id,
    width: full.info.width,
    height: full.info.height,
    hash: createHash('sha256').update(full.data).digest('hex').slice(0, 10),
    files: [fullPath, thumbPath],
  };
}

/** Processa todas as fotos; se qualquer uma falhar, apaga o que já foi gravado. */
export async function processImages(
  files: InputFile[],
  kinds: ImageKind[],
  mediaDir: string,
  coupleId: string,
  newId: () => string,
): Promise<ProcessedPhoto[]> {
  const dir = photoDir(mediaDir, coupleId);
  await mkdir(dir, { recursive: true, mode: 0o750 });
  const results = await Promise.allSettled(
    files.map((f, i) => withSlot(() => processOne(f, kinds[i] ?? 'jpeg', dir, newId()))),
  );
  const ok = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed) {
    await removeFiles(ok.flatMap((p) => p.files));
    throw failed.reason;
  }
  return ok;
}
