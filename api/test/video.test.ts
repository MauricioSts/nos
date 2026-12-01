import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCouple, multipart, jpegFiles, createTestApp, type TestCtx } from './helpers.js';

let t: TestCtx;
let c: Awaited<ReturnType<typeof createCouple>>;
let clip: Buffer;

beforeAll(async () => {
  t = await createTestApp();
  c = await createCouple(t.app);
  // 2 s, 1920x1080 a 60 fps, com áudio: tem que sair 1280x720, 30 fps
  const out = join(t.mediaDir, 'fonte.mov');
  execFileSync('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=1920x1080:rate=60:duration=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libx264', '-preset', 'ultrafast',
    '-c:a', 'aac', '-shortest', out,
  ]);
  clip = readFileSync(out);
});
afterAll(async () => {
  await t.close();
});

const auth = (token: string) => ({ cookies: { memories_session: token } });

const post = (url: string, token: string, fields: Record<string, string>, files: Parameters<typeof multipart>[1]) => {
  const body = multipart(fields, files);
  return t.app.inject({ method: 'POST', url, ...auth(token), payload: body.payload, headers: body.headers });
};

describe('vídeo', () => {
  it('cria memória com foto + vídeo: responde na hora com pôster e comprime depois', async () => {
    const photo = await jpegFiles(1);
    const res = await post('/memories', c.a, { title: 'Show', date: '2026-05-01', place: '', category: 'role' }, [
      ...photo,
      { filename: 'IMG_0001.MOV', contentType: 'video/quicktime', data: clip },
    ]);
    expect(res.statusCode).toBe(201);
    const v = res.json().photos[1];
    expect(v).toMatchObject({ kind: 'video', status: 'processing', videoUrl: null });
    expect(v.durationMs).toBeGreaterThan(1500);
    expect(v.width).toBe(1600);
    expect(v.height).toBe(900);

    const poster = await t.app.inject({ method: 'GET', url: `/media/${v.id}/full`, ...auth(c.b) });
    expect(poster.statusCode).toBe(200);
    expect(poster.headers['content-type']).toBe('image/avif');
    const early = await t.app.inject({ method: 'GET', url: `/media/${v.id}/video`, ...auth(c.b) });
    expect(early.statusCode).toBe(404);

    await t.videos.idle();
    const m = (await t.app.inject({ method: 'GET', url: `/memories/${res.json().id}`, ...auth(c.b) })).json();
    const ready = m.photos[1];
    expect(ready.status).toBe('ready');
    expect(ready.videoUrl).toContain(`/media/${v.id}/video?v=`);
    const dir = join(t.mediaDir, c.coupleId);
    expect(existsSync(join(dir, `${v.id}-src`))).toBe(false);
    const mp4 = join(dir, `${v.id}.mp4`);
    const probe = JSON.parse(
      execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', mp4]).toString(),
    ) as { streams: { codec_type: string; codec_name: string; width?: number; height?: number; avg_frame_rate?: string }[] };
    const vs = probe.streams.find((s) => s.codec_type === 'video')!;
    expect(vs.codec_name).toBe('h264');
    expect([vs.width, vs.height]).toEqual([1280, 720]);
    expect(vs.avg_frame_rate).toBe('30/1');
    expect(probe.streams.some((s) => s.codec_type === 'audio' && s.codec_name === 'aac')).toBe(true);

    const full = await t.app.inject({ method: 'GET', url: `/media/${v.id}/video`, ...auth(c.b) });
    expect(full.statusCode).toBe(200);
    expect(full.headers['content-type']).toBe('video/mp4');
    expect(full.headers['accept-ranges']).toBe('bytes');
    const size = full.rawPayload.length;

    const part = await t.app.inject({ method: 'GET', url: `/media/${v.id}/video`, ...auth(c.b), headers: { range: 'bytes=0-99' } });
    expect(part.statusCode).toBe(206);
    expect(part.headers['content-range']).toBe(`bytes 0-99/${size}`);
    expect(part.rawPayload.length).toBe(100);
    expect(part.rawPayload.equals(full.rawPayload.subarray(0, 100))).toBe(true);

    const bad = await t.app.inject({ method: 'GET', url: `/media/${v.id}/video`, ...auth(c.b), headers: { range: `bytes=${size}-` } });
    expect(bad.statusCode).toBe(416);

    // apagar a memória leva o vídeo junto
    await t.app.inject({ method: 'DELETE', url: `/memories/${m.id}`, ...auth(c.a) });
    expect(existsSync(mp4)).toBe(false);
  });

  it('arquivo que diz ser vídeo mas não é → 422 e não sobra lixo', async () => {
    const res = await post('/memories', c.a, { title: 'Falso', date: '2026-05-01', place: '', category: 'role' }, [
      { filename: 'falso.mp4', contentType: 'video/mp4', data: Buffer.from('não sou vídeo') },
    ]);
    expect(res.statusCode).toBe(422);
    const { readdirSync } = await import('node:fs');
    const dir = join(t.mediaDir, c.coupleId);
    expect(readdirSync(dir).filter((f) => f.startsWith('upload-') || f.endsWith('-src'))).toEqual([]);
  });

  it('vídeo apagado no meio da compressão não deixa arquivo', async () => {
    const res = await post('/memories', c.a, { title: 'Rápido', date: '2026-05-02', place: '', category: 'role' }, [
      ...(await jpegFiles(1)),
      { filename: 'v.mp4', contentType: 'video/mp4', data: clip },
    ]);
    const m = res.json();
    const vid = m.photos[1].id;
    await t.app.inject({ method: 'DELETE', url: `/memories/${m.id}/photos/${vid}`, ...auth(c.a) });
    await t.videos.idle();
    const dir = join(t.mediaDir, c.coupleId);
    expect(existsSync(join(dir, `${vid}.mp4`))).toBe(false);
    expect(existsSync(join(dir, `${vid}-src`))).toBe(false);
  });
});
