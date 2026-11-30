import { z } from 'zod';
import { CATEGORIES } from './db/schema.js';
import { AppError, notFound, zodFields } from './errors.js';

/** Mensagens genéricas em português para o que não tiver mensagem própria. */
export const ptErrorMap: z.ZodErrorMap = (issue) => {
  switch (issue.code) {
    case z.ZodIssueCode.invalid_type:
      if (issue.received === 'undefined') return { message: 'Campo obrigatório.' };
      if (issue.received === 'null') return { message: 'Este campo não pode ficar vazio.' };
      return { message: 'Valor inválido.' };
    case z.ZodIssueCode.invalid_enum_value:
      return { message: 'Opção inválida.' };
    case z.ZodIssueCode.invalid_string:
      return { message: 'Formato inválido.' };
    case z.ZodIssueCode.too_small:
      return { message: 'Valor curto ou pequeno demais.' };
    case z.ZodIssueCode.too_big:
      return { message: 'Valor longo ou grande demais.' };
    case z.ZodIssueCode.unrecognized_keys:
      return { message: 'Campos desconhecidos.' };
    default:
      return { message: 'Valor inválido.' };
  }
};

export function parseOrThrow<S extends z.ZodTypeAny>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data, { errorMap: ptErrorMap });
  if (!result.success) {
    const first = result.error.issues[0]?.message ?? 'Confira os campos destacados.';
    throw new AppError(422, 'VALIDATION', first, zodFields(result.error));
  }
  return result.data as z.output<S>;
}

// ---------- campos reutilizáveis ----------

const charCount = (s: string) => Array.from(s).length;

export const isValidYmd = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d && y >= 1900;
};

export const dateSchema = (label: string) =>
  z
    .string({ required_error: `Informe ${label}.`, invalid_type_error: `${cap(label)} inválida.` })
    .trim()
    .refine(isValidYmd, { message: `${cap(label)} inválida (use AAAA-MM-DD).` });

function cap(s: string) {
  const t = s.replace(/^(a|o) /, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export const personNameSchema = z
  .string({ required_error: 'Informe o nome.', invalid_type_error: 'Nome inválido.' })
  .trim()
  .min(1, 'Informe o nome.')
  .refine((s) => charCount(s) <= 40, { message: 'O nome pode ter no máximo 40 caracteres.' });

export const titleSchema = z
  .string({ required_error: 'Informe um título.', invalid_type_error: 'Título inválido.' })
  .trim()
  .min(1, 'Informe um título.')
  .refine((s) => charCount(s) <= 60, { message: 'O título pode ter no máximo 60 caracteres.' });

export const placeSchema = z
  .string({ invalid_type_error: 'Lugar inválido.' })
  .trim()
  .refine((s) => charCount(s) <= 50, { message: 'O lugar pode ter no máximo 50 caracteres.' });

export const categorySchema = z.enum(CATEGORIES, {
  errorMap: () => ({ message: 'Escolha uma categoria válida.' }),
});

export const scoreSchema = z
  .number({ invalid_type_error: 'A nota deve ser um número de 1 a 10.' })
  .int('A nota deve ser um número inteiro de 1 a 10.')
  .min(1, 'A nota deve ser de 1 a 10.')
  .max(10, 'A nota deve ser de 1 a 10.');

/** Comentário: aparado; vazio vira null. */
export const noteSchema = z
  .string({ invalid_type_error: 'Comentário inválido.' })
  .transform((s) => s.trim())
  .refine((s) => charCount(s) <= 240, { message: 'O comentário pode ter no máximo 240 caracteres.' })
  .transform((s) => (s === '' ? null : s));

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === 'string' && UUID_RE.test(s);

/** Lê um parâmetro de rota que deve ser UUID; qualquer coisa diferente vira 404. */
export function uuidParam(params: unknown, key: string, message = 'Não encontrado.'): string {
  const value = params && typeof params === 'object' ? (params as Record<string, unknown>)[key] : undefined;
  if (!isUuid(value)) throw notFound(message);
  return value.toLowerCase();
}
