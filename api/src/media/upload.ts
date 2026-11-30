// Leitura do multipart: campos de texto + arquivos em memória (cada um ≤ MAX_FILE_BYTES).
import type { FastifyReply, FastifyRequest } from 'fastify';
import { MAX_UPLOAD_REQUEST_BYTES } from '../context.js';
import { tooLarge, validation } from '../errors.js';
import type { InputFile } from './pipeline.js';

export interface UploadResult {
  fields: Record<string, string>;
  files: InputFile[];
  /** quantos arquivos vieram além do limite (descartados) */
  overflow: number;
}

/** preValidation: recusa cedo envios que não são multipart ou que passam do tamanho total. */
export async function checkUploadSize(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const length = Number(request.headers['content-length'] ?? 0);
  if (Number.isFinite(length) && length > MAX_UPLOAD_REQUEST_BYTES) {
    throw tooLarge('O envio passou de 160 MB. Mande menos fotos por vez.');
  }
  if (!request.isMultipart()) {
    throw validation('Envie as fotos como multipart/form-data.');
  }
}

export async function readUpload(request: FastifyRequest, maxFiles: number): Promise<UploadResult> {
  const fields: Record<string, string> = {};
  const files: InputFile[] = [];
  let overflow = 0;
  for await (const part of request.parts()) {
    if (part.type === 'file') {
      if (files.length >= maxFiles) {
        part.file.resume(); // descarta o conteúdo
        await new Promise<void>((resolve) => part.file.on('end', resolve).on('error', () => resolve()));
        overflow++;
        continue;
      }
      const buffer = await part.toBuffer();
      if (buffer.length === 0 && !part.filename) continue; // input de arquivo vazio
      files.push({ buffer, filename: part.filename ?? '' });
    } else if (typeof part.value === 'string') {
      fields[part.fieldname] = part.value;
    }
  }
  return { fields, files, overflow };
}
