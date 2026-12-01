// Leitura do multipart: campos de texto + arquivos. Fotos ficam em memória (≤ MAX_FILE_BYTES);
// vídeos vão direto pro disco (≤ MAX_VIDEO_BYTES), sem passar inteiros pela RAM.
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { MAX_UPLOAD_REQUEST_BYTES } from '../context.js';
import { tooLarge, validation } from '../errors.js';
import { MAX_FILE_BYTES, MAX_VIDEO_BYTES, removeFiles, type InputFile } from './pipeline.js';

export interface UploadResult {
  fields: Record<string, string>;
  files: InputFile[];
  /** quantos arquivos vieram além do limite (descartados) */
  overflow: number;
}

const MB = 1024 * 1024;
const VIDEO_EXT = /\.(mp4|m4v|mov|qt|webm|3gp|3g2|mkv|avi)$/i;

const isVideoPart = (mimetype: string | undefined, filename: string | undefined) =>
  (mimetype ?? '').startsWith('video/') || VIDEO_EXT.test(filename ?? '');

/** preValidation: recusa cedo envios que não são multipart ou que passam do tamanho total. */
export async function checkUploadSize(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const length = Number(request.headers['content-length'] ?? 0);
  if (Number.isFinite(length) && length > MAX_UPLOAD_REQUEST_BYTES) {
    throw tooLarge(`O envio passou de ${MAX_UPLOAD_REQUEST_BYTES / MB} MB. Mande menos coisa por vez.`);
  }
  if (!request.isMultipart()) {
    throw validation('Envie as fotos como multipart/form-data.');
  }
}

export async function readUpload(
  request: FastifyRequest,
  maxFiles: number,
  tmpDir: string,
): Promise<UploadResult> {
  const fields: Record<string, string> = {};
  const files: InputFile[] = [];
  let overflow = 0;
  try {
    for await (const part of request.parts()) {
      if (part.type === 'file') {
        if (files.length >= maxFiles) {
          part.file.resume(); // descarta o conteúdo
          await new Promise<void>((resolve) => part.file.on('end', resolve).on('error', () => resolve()));
          overflow++;
          continue;
        }
        const name = part.filename ?? '';
        if (isVideoPart(part.mimetype, name)) {
          await mkdir(tmpDir, { recursive: true, mode: 0o750 });
          const path = join(tmpDir, `upload-${randomUUID()}`);
          files.push({ type: 'video', path, filename: name }); // entra antes pra ser limpo se falhar
          await pipeline(part.file, createWriteStream(path, { mode: 0o640 }));
          if (part.file.truncated) {
            throw tooLarge(`"${name || 'o vídeo'}" passa de ${MAX_VIDEO_BYTES / MB} MB.`);
          }
          continue;
        }
        const buffer = await part.toBuffer();
        if (buffer.length === 0 && !name) continue; // input de arquivo vazio
        if (buffer.length > MAX_FILE_BYTES) {
          throw tooLarge(`"${name || 'a foto'}" passa de ${MAX_FILE_BYTES / MB} MB.`);
        }
        files.push({ type: 'image', buffer, filename: name });
      } else if (typeof part.value === 'string') {
        fields[part.fieldname] = part.value;
      }
    }
  } catch (err) {
    await discardUpload(files);
    throw err;
  }
  return { fields, files, overflow };
}

/** Apaga os vídeos temporários de um upload que não vai ser usado. */
export async function discardUpload(files: InputFile[]): Promise<void> {
  await removeFiles(files.flatMap((f) => (f.type === 'video' ? [f.path] : [])));
}
