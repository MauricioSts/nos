import type { ApiErrorBody } from './types';

export const API_URL = (
  import.meta.env.VITE_API_URL || (import.meta.env.PROD ? 'https://memoriesapi.mauriciosts.com' : 'http://localhost:3333')
).replace(/\/+$/, '');

export class ApiError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;
  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/** Chamado em qualquer 401 fora de /auth/* (sessão expirada ou inexistente). */
let unauthorizedHandler: (() => void) | null = null;
export const onUnauthorized = (fn: () => void) => {
  unauthorizedHandler = fn;
};

const isAuthRoute = (path: string) => path.startsWith('/auth/');

/** Converte qualquer resposta de erro (ou ausência dela) em ApiError com mensagem em português. */
export function toApiError(status: number, body: unknown): ApiError {
  const e = (body as ApiErrorBody | null)?.error;
  if (e && typeof e.message === 'string') return new ApiError(status, e.code ?? 'INTERNAL', e.message, e.fields);
  if (status === 0) return new ApiError(0, 'NETWORK', 'Sem conexão — tente de novo.');
  if (status === 413) return new ApiError(status, 'PAYLOAD_TOO_LARGE', 'Arquivo grande demais.');
  if (status === 429) return new ApiError(status, 'RATE_LIMITED', 'Muitas tentativas. Espere um pouco.');
  return new ApiError(status, 'INTERNAL', 'Algo deu errado. Tente de novo.');
}

export function handleStatus(path: string, status: number) {
  if (status === 401 && !isAuthRoute(path)) unauthorizedHandler?.();
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const hasBody = init.body !== undefined;
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method: init.method ?? 'GET',
      credentials: 'include',
      headers: hasBody ? { 'content-type': 'application/json' } : undefined,
      body: hasBody ? JSON.stringify(init.body) : undefined
    });
  } catch {
    throw toApiError(0, null);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    handleStatus(path, res.status);
    throw toApiError(res.status, data);
  }
  return data as T;
}

/**
 * Envio multipart com progresso (fetch ainda não expõe progresso de upload).
 * `onProgress` recebe 0..1.
 */
export function upload<T>(path: string, method: 'POST', form: FormData, onProgress?: (p: number) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, API_URL + path);
    xhr.withCredentials = true;
    xhr.responseType = 'text';
    xhr.upload.onprogress = e => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.onerror = () => reject(toApiError(0, null));
    xhr.onabort = () => reject(toApiError(0, null));
    xhr.onload = () => {
      let data: unknown = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(1);
        resolve(data as T);
      } else {
        handleStatus(path, xhr.status);
        reject(toApiError(xhr.status, data));
      }
    };
    xhr.send(form);
  });
}
