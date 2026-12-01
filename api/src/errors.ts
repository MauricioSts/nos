import { ZodError } from 'zod';

export type ErrorCode =
  | 'RANGE_NOT_SATISFIABLE'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'EMAIL_NOT_VERIFIED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'PAYLOAD_TOO_LARGE'
  | 'VALIDATION'
  | 'RATE_LIMITED'
  | 'INTERNAL';

export interface ErrorBody {
  error: { code: ErrorCode; message: string; fields?: Record<string, string> };
}

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;
  readonly fields?: Record<string, string>;

  constructor(statusCode: number, code: ErrorCode, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    if (fields && Object.keys(fields).length > 0) this.fields = fields;
  }
}

export const unauthorized = (message = 'Você precisa entrar na sua conta.') =>
  new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'Você não tem permissão para isso.') =>
  new AppError(403, 'FORBIDDEN', message);
export const notFound = (message = 'Não encontrado.') => new AppError(404, 'NOT_FOUND', message);
export const conflict = (message: string) => new AppError(409, 'CONFLICT', message);
export const tooLarge = (message = 'O envio é grande demais.') =>
  new AppError(413, 'PAYLOAD_TOO_LARGE', message);
export const validation = (message: string, fields?: Record<string, string>) =>
  new AppError(422, 'VALIDATION', message, fields);
export const rateLimited = (message = 'Muitas requisições. Espere um pouco e tente de novo.') =>
  new AppError(429, 'RATE_LIMITED', message);

export function errorBody(code: ErrorCode, message: string, fields?: Record<string, string>): ErrorBody {
  return fields && Object.keys(fields).length > 0
    ? { error: { code, message, fields } }
    : { error: { code, message } };
}

export function zodFields(err: ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join('.');
    if (key && !(key in fields)) fields[key] = issue.message;
  }
  return fields;
}

/** Converte qualquer erro (nosso, do zod, do Fastify ou de plugins) no formato do contrato. */
export function toErrorResponse(err: unknown): { status: number; body: ErrorBody; internal: boolean } {
  if (err instanceof AppError) {
    return { status: err.statusCode, body: errorBody(err.code, err.message, err.fields), internal: false };
  }
  if (err instanceof ZodError) {
    const first = err.issues[0]?.message ?? 'Confira os campos destacados.';
    return { status: 422, body: errorBody('VALIDATION', first, zodFields(err)), internal: false };
  }

  const e = (err && typeof err === 'object' ? err : {}) as { statusCode?: unknown; code?: unknown };
  const status = typeof e.statusCode === 'number' ? e.statusCode : 500;
  const code = typeof e.code === 'string' ? e.code : '';

  if (code === 'FST_REQ_FILE_TOO_LARGE') {
    return { status: 413, body: errorBody('PAYLOAD_TOO_LARGE', 'Cada foto pode ter no máximo 15 MB.'), internal: false };
  }
  if (code === 'FST_FILES_LIMIT' || code === 'FST_PARTS_LIMIT' || code === 'FST_FIELDS_LIMIT') {
    return { status: 413, body: errorBody('PAYLOAD_TOO_LARGE', 'Arquivos ou campos demais no envio.'), internal: false };
  }
  switch (status) {
    case 400:
    case 406:
    case 415:
    case 422:
      return {
        status: 422,
        body: errorBody(
          'VALIDATION',
          status === 415 ? 'Formato de envio não suportado.' : 'Requisição inválida. Confira os dados enviados.',
        ),
        internal: false,
      };
    case 401:
      return { status, body: errorBody('UNAUTHORIZED', 'Você precisa entrar na sua conta.'), internal: false };
    case 403:
      return { status, body: errorBody('FORBIDDEN', 'Você não tem permissão para isso.'), internal: false };
    case 404:
      return { status, body: errorBody('NOT_FOUND', 'Não encontrado.'), internal: false };
    case 409:
      return { status, body: errorBody('CONFLICT', 'Conflito com o estado atual.'), internal: false };
    case 413:
      return { status, body: errorBody('PAYLOAD_TOO_LARGE', 'O envio é grande demais.'), internal: false };
    case 429:
      return {
        status,
        body: errorBody('RATE_LIMITED', 'Muitas requisições. Espere um pouco e tente de novo.'),
        internal: false,
      };
    default:
      return {
        status: 500,
        body: errorBody('INTERNAL', 'Algo deu errado do nosso lado. Tente de novo em instantes.'),
        internal: true,
      };
  }
}
