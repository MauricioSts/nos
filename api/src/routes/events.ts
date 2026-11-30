import type { OutgoingHttpHeaders } from 'node:http';
import type { FastifyPluginAsync } from 'fastify';
import { requireUser } from '../auth/session.js';
import type { AppContext } from '../context.js';
import type { SseClient } from '../realtime/bus.js';

export const PING_INTERVAL_MS = 25_000;

export const eventRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  app.get('/events', async (request, reply) => {
    const auth = requireUser(request);

    // Daqui em diante escrevemos direto no socket.
    reply.hijack();
    const res = reply.raw;

    // Headers já definidos pelos plugins (CORS com credentials, helmet...) + os do SSE.
    const headers: OutgoingHttpHeaders = {};
    for (const [key, value] of Object.entries(reply.getHeaders())) {
      if (value !== undefined) headers[key] = value;
    }
    const origin = request.headers.origin;
    // Fallback caso o hook de CORS não tenha posto os headers (não deveria acontecer).
    if (origin && !headers['access-control-allow-origin'] && ctx.corsOrigins.includes(origin)) {
      headers['access-control-allow-origin'] = origin;
      headers['access-control-allow-credentials'] = 'true';
      headers['vary'] = 'Origin';
    }
    delete headers['content-length'];
    headers['content-type'] = 'text/event-stream; charset=utf-8';
    headers['cache-control'] = 'no-cache, no-transform';
    headers['connection'] = 'keep-alive';
    headers['x-accel-buffering'] = 'no';

    res.writeHead(200, headers);
    res.write('retry: 3000\n\n');
    res.write(': connected\n\n');

    const client: SseClient = {
      userId: auth.user.id,
      send(event, data) {
        if (res.writableEnded || res.destroyed) return;
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      },
      close() {
        if (!res.writableEnded) res.end();
      },
    };
    ctx.bus.add(client, auth.coupleId);

    const ping = setInterval(() => {
      if (!res.writableEnded && !res.destroyed) res.write(': ping\n\n');
    }, PING_INTERVAL_MS);
    ping.unref();

    const cleanup = () => {
      clearInterval(ping);
      ctx.bus.remove(client);
    };
    // 'close' da resposta = conexão encerrada (cliente saiu ou servidor fechou).
    res.on('close', cleanup);
  });
};
