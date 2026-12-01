// Pipeline de mídia.
// Fotos: detecta o formato pelos magic bytes, corrige a orientação (EXIF), remove metadados e grava
// a variante full em AVIF (1600px, ~metade do tamanho do WebP) e a thumb em WebP (480px, decodifica rápido).
// Vídeos: o arquivo enviado fica em disco como "-src", o pôster sai na hora (full/thumb como numa foto)
// e a compressão em H.264 roda depois, na fila (media/video.ts).
import { createHash } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import convertHeic from 'heic-convert';
import sharp from 'sharp';
import { validation } from '../errors.js';
import { evictCached } from './cache.js';
import { extractPoster, probeVideo, MAX_VIDEO_SECONDS } from './video.js';

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 300 * 1024 * 1024;
export const MAX_PHOTOS_PER_MEMORY = 10;
const FULL_MAX = 1600;
const THUMB_MAX = 480;
const MAX_PIXELS = 100_000_000;

export type Variant = 'full' | 'thumb';
export type FullFormat = 'webp' | 'avif';
export type ImageKind = 'jpeg' | 'png' | 'webp' | 'gif' | 'heic' | 'avif';

export type InputFile =
  | { type: 'image'; buffer: Buffer; filename: string }
  /** vídeo já gravado em disco (arquivo temporário dentro da pasta do casal) */
  | { type: 'video'; path: string; filename: string };

export interface ProcessedPhoto {
  id: string;
  kind: 'photo' | 'video';
  format: FullFormat;
  status: 'ready' | 'processing';
  durationMs: number | null;
  width: number;
  height: number;
  hash: string;
  files: string[];
}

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

const NOT_IMAGE = 'Só dá pra enviar fotos (JPEG, PNG, WebP, HEIC) e vídeos (MP4, MOV).';

/** Garante que todas as imagens são suportadas (pelo conteúdo, não pelo mime). Vídeos são checados pelo ffprobe. */
export function assertImages(files: InputFile[]): (ImageKind | null)[] {
  return files.map((f) => {
    if (f.type === 'video') return null;
    const kind = detectKind(f.buffer);
    if (!kind) {
      const msg = `"${f.filename || 'arquivo'}" não é uma foto válida. ${NOT_IMAGE}`;
      throw validation(msg, { photos: msg });
    }
    return kind;
  });
}

export const photoDir = (mediaDir: string, coupleId: string) => join(mediaDir, coupleId);
export const photoPath = (
  mediaDir: string,
  coupleId: string,
  photoId: string,
  variant: Variant,
  format: FullFormat = 'webp',
) => join(photoDir(mediaDir, coupleId), `${photoId}-${variant}.${variant === 'thumb' ? 'webp' : format}`);
export const videoPath = (mediaDir: string, coupleId: string, photoId: string) =>
  join(photoDir(mediaDir, coupleId), `${photoId}.mp4`);
export const videoSourcePath = (mediaDir: string, coupleId: string, photoId: string) =>
  join(photoDir(mediaDir, coupleId), `${photoId}-src`);

/** Todos os arquivos que um item pode ter (foto antiga em WebP, nova em AVIF, vídeo e original do vídeo). */
export const filesOfPhoto = (mediaDir: string, coupleId: string, photoId: string) => [
  photoPath(mediaDir, coupleId, photoId, 'full', 'webp'),
  photoPath(mediaDir, coupleId, photoId, 'full', 'avif'),
  photoPath(mediaDir, coupleId, photoId, 'thumb'),
  videoPath(mediaDir, coupleId, photoId),
  `${videoPath(mediaDir, coupleId, photoId)}.part`,
  videoSourcePath(mediaDir, coupleId, photoId),
];

export async function removeFiles(paths: string[]): Promise<void> {
  for (const p of paths) evictCached(p);
  await Promise.all(paths.map((p) => rm(p, { force: true }).catch(() => undefined)));
}

// Fila global de imagens: no máximo 3 processando ao mesmo tempo no processo inteiro (4 núcleos).
const MAX_PARALLEL = 3;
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

/** Grava full (AVIF) + thumb (WebP) a partir de uma imagem decodificável. */
async function writeVariants(source: Buffer, dir: string, id: string) {
  const base = () => sharp(source, { limitInputPixels: MAX_PIXELS, animated: false }).rotate();
  const [full, thumb] = await Promise.all([
    base()
      .resize(FULL_MAX, FULL_MAX, { fit: 'inside', withoutEnlargement: true })
      .avif({ quality: 50, effort: 2 })
      .toBuffer({ resolveWithObject: true }),
    base()
      .resize(THUMB_MAX, THUMB_MAX, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 72, effort: 4 })
      .toBuffer(),
  ]);
  const fullPath = join(dir, `${id}-full.avif`);
  const thumbPath = join(dir, `${id}-thumb.webp`);
  await writeFile(fullPath, full.data, { mode: 0o640 });
  await writeFile(thumbPath, thumb, { mode: 0o640 });
  return {
    width: full.info.width,
    height: full.info.height,
    hash: createHash('sha256').update(full.data).digest('hex').slice(0, 10),
    files: [fullPath, thumbPath],
  };
}

async function processImage(
  file: Extract<InputFile, { type: 'image' }>,
  kind: ImageKind,
  dir: string,
  id: string,
): Promise<ProcessedPhoto> {
  const unreadable = () => {
    const msg = `Não deu pra ler "${file.filename || 'a foto'}".`;
    return validation(msg, { photos: msg });
  };
  let source: Buffer;
  try {
    source = await decodable(file.buffer, kind);
  } catch {
    throw unreadable();
  }
  try {
    const v = await writeVariants(source, dir, id);
    return { id, kind: 'photo', format: 'avif', status: 'ready', durationMs: null, ...v };
  } catch {
    await removeFiles([join(dir, `${id}-full.avif`), join(dir, `${id}-thumb.webp`)]);
    throw unreadable();
  }
}

async function processVideo(
  file: Extract<InputFile, { type: 'video' }>,
  dir: string,
  id: string,
): Promise<ProcessedPhoto> {
  const name = file.filename || 'o vídeo';
  const src = join(dir, `${id}-src`);
  await rename(file.path, src);
  const fail = async (msg: string) => {
    await removeFiles([src, join(dir, `${id}-full.avif`), join(dir, `${id}-thumb.webp`)]);
    return validation(msg, { photos: msg });
  };
  const info = await probeVideo(src).catch(() => null);
  if (!info) throw await fail(`Não deu pra ler "${name}". ${NOT_IMAGE}`);
  if (info.durationMs > MAX_VIDEO_SECONDS * 1000) {
    throw await fail(`"${name}" passa de ${MAX_VIDEO_SECONDS / 60} minutos. Corte o vídeo e tente de novo.`);
  }
  let poster: Buffer;
  try {
    poster = await extractPoster(src, info.durationMs);
  } catch {
    throw await fail(`Não deu pra ler "${name}".`);
  }
  try {
    const v = await writeVariants(poster, dir, id);
    return {
      id,
      kind: 'video',
      format: 'avif',
      status: 'processing',
      durationMs: info.durationMs,
      ...v,
      files: [...v.files, src],
    };
  } catch {
    throw await fail(`Não deu pra ler "${name}".`);
  }
}

/** Processa todos os itens; se qualquer um falhar, apaga o que já foi gravado (e os vídeos temporários). */
export async function processImages(
  files: InputFile[],
  kinds: (ImageKind | null)[],
  mediaDir: string,
  coupleId: string,
  newId: () => string,
): Promise<ProcessedPhoto[]> {
  const dir = photoDir(mediaDir, coupleId);
  await mkdir(dir, { recursive: true, mode: 0o750 });
  const results = await Promise.allSettled(
    files.map((f, i) =>
      withSlot(() =>
        f.type === 'video' ? processVideo(f, dir, newId()) : processImage(f, kinds[i] ?? 'jpeg', dir, newId()),
      ),
    ),
  );
  const ok = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed) {
    await removeFiles([
      ...ok.flatMap((p) => p.files),
      ...files.flatMap((f) => (f.type === 'video' ? [f.path] : [])),
    ]);
    throw failed.reason;
  }
  return ok;
}
