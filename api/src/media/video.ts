// Vídeo: ffprobe/ffmpeg do sistema (apt install ffmpeg).
// O upload responde assim que o pôster fica pronto; a compressão em H.264 roda aqui, um vídeo por vez,
// e avisa os aparelhos (memory.updated) quando termina.
import { spawn } from 'node:child_process';
import { rename, rm, stat } from 'node:fs/promises';
import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import { memories, photos } from '../db/schema.js';
import type { EventBus } from '../realtime/bus.js';
import { getMemory } from '../services/memories.js';

export const MAX_VIDEO_SECONDS = 5 * 60;
/** lado maior do vídeo comprimido (720p) */
const VIDEO_MAX = 1280;
const TRANSCODE_TIMEOUT_MS = 20 * 60 * 1000;

interface RunResult {
  stdout: Buffer;
  stderr: string;
}

function run(cmd: string, args: string[], timeoutMs: number): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let err = '';
    child.stdout.on('data', (c: Buffer) => out.push(c));
    child.stderr.on('data', (c: Buffer) => {
      if (err.length < 8000) err += c.toString();
    });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout: Buffer.concat(out), stderr: err });
      else reject(new Error(`${cmd} saiu com ${code}: ${err.slice(-600)}`));
    });
  });
}

export interface VideoInfo {
  durationMs: number;
  fps: number;
  hasAudio: boolean;
}

export async function probeVideo(path: string): Promise<VideoInfo> {
  const { stdout } = await run(
    'ffprobe',
    ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', path],
    30_000,
  );
  const data = JSON.parse(stdout.toString()) as {
    streams?: { codec_type?: string; r_frame_rate?: string; avg_frame_rate?: string; duration?: string }[];
    format?: { duration?: string };
  };
  const video = data.streams?.find((s) => s.codec_type === 'video');
  if (!video) throw new Error('sem trilha de vídeo');
  const seconds = Number(data.format?.duration ?? video.duration);
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('duração inválida');
  const rate = (video.avg_frame_rate && video.avg_frame_rate !== '0/0' ? video.avg_frame_rate : video.r_frame_rate) ?? '30/1';
  const [n, d] = rate.split('/').map(Number);
  const fps = n && d ? n / d : 30;
  return {
    durationMs: Math.round(seconds * 1000),
    fps,
    hasAudio: !!data.streams?.some((s) => s.codec_type === 'audio'),
  };
}

/** Um quadro do começo do vídeo (já girado) em JPEG, pra virar pôster. */
export async function extractPoster(path: string, durationMs: number): Promise<Buffer> {
  const at = Math.min(0.5, durationMs / 2000).toFixed(2);
  const { stdout } = await run(
    'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', '-ss', at, '-i', path, '-frames:v', '1', '-q:v', '2', '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1'],
    60_000,
  );
  if (stdout.length === 0) throw new Error('pôster vazio');
  return stdout;
}

/** Comprime pra H.264/AAC em MP4 (toca em qualquer navegador), 720p, até 30 fps, com faststart. */
export async function transcode(src: string, out: string): Promise<VideoInfo> {
  const info = await probeVideo(src);
  const even = (v: string) => `trunc(${v}/2)*2`;
  const filters = [
    `scale='if(gte(iw,ih),min(${VIDEO_MAX},${even('iw')}),-2)':'if(gte(iw,ih),-2,min(${VIDEO_MAX},${even('ih')}))'`,
    ...(info.fps > 31 ? ['fps=30'] : []),
    'format=yuv420p',
  ];
  const part = `${out}.part`;
  const args = [
    '-n', '10', 'ffmpeg', '-hide_banner', '-loglevel', 'error', '-y',
    '-i', src,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', filters.join(','),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '27', '-profile:v', 'high',
    '-maxrate', '3M', '-bufsize', '6M',
    '-c:a', 'aac', '-b:a', '96k', '-ac', '2',
    '-map_metadata', '-1', '-movflags', '+faststart',
    '-f', 'mp4', part,
  ];
  try {
    await run('nice', args, TRANSCODE_TIMEOUT_MS);
    await rename(part, out);
  } catch (err) {
    await rm(part, { force: true });
    throw err;
  }
  return info;
}

interface Job {
  photoId: string;
  coupleId: string;
}

/** Fila de compressão: um vídeo por vez (o ffmpeg já usa todos os núcleos). */
export class VideoQueue {
  private readonly jobs: Job[] = [];
  private active: Promise<void> | null = null;
  private stopped = false;

  constructor(
    private readonly db: Db,
    private readonly paths: {
      source: (coupleId: string, photoId: string) => string;
      video: (coupleId: string, photoId: string) => string;
      remove: (paths: string[]) => Promise<void>;
    },
    private readonly bus: EventBus,
    private readonly publicUrl: string,
    private readonly log: (msg: string, err?: unknown) => void = () => {},
  ) {}

  enqueue(photoId: string, coupleId: string): void {
    if (this.stopped) return;
    this.jobs.push({ photoId, coupleId });
    if (!this.active) this.active = this.drain();
  }

  /** Resolve quando a fila esvaziar (testes). */
  async idle(): Promise<void> {
    while (this.active) await this.active;
  }

  stop(): void {
    this.stopped = true;
    this.jobs.length = 0;
  }

  /** Ao subir: retoma vídeos que ficaram no meio; sem o original, marca como falha. */
  async recover(): Promise<void> {
    const rows = await this.db
      .select({ id: photos.id, coupleId: memories.coupleId })
      .from(photos)
      .innerJoin(memories, eq(memories.id, photos.memoryId))
      .where(eq(photos.status, 'processing'));
    for (const r of rows) {
      const exists = await stat(this.paths.source(r.coupleId, r.id)).then(() => true, () => false);
      if (exists) this.enqueue(r.id, r.coupleId);
      else await this.finish(r, 'failed');
    }
  }

  private async drain(): Promise<void> {
    try {
      let job: Job | undefined;
      while (!this.stopped && (job = this.jobs.shift())) {
        await this.process(job).catch((err) => this.log('falha no vídeo', err));
      }
    } finally {
      this.active = null;
    }
  }

  private async process(job: Job): Promise<void> {
    const src = this.paths.source(job.coupleId, job.photoId);
    const out = this.paths.video(job.coupleId, job.photoId);
    let status: 'ready' | 'failed' = 'ready';
    let durationMs: number | undefined;
    try {
      durationMs = (await transcode(src, out)).durationMs;
    } catch (err) {
      this.log('falha ao comprimir vídeo', err);
      status = 'failed';
    }
    if (this.stopped) return; // encerrando: o original fica e o recover() retoma no próximo boot
    await this.paths.remove([src]);
    await this.finish(job, status, durationMs);
  }

  private async finish(job: { id?: string; photoId?: string; coupleId: string }, status: 'ready' | 'failed', durationMs?: number) {
    const photoId = job.photoId ?? job.id!;
    const updated = await this.db
      .update(photos)
      .set({ status, ...(durationMs ? { durationMs } : {}) })
      .where(and(eq(photos.id, photoId), eq(photos.status, 'processing')))
      .returning({ memoryId: photos.memoryId });
    const memoryId = updated[0]?.memoryId;
    if (!memoryId) {
      // apagaram o vídeo (ou a memória) enquanto comprimia
      await this.paths.remove([this.paths.video(job.coupleId, photoId)]);
      return;
    }
    if (status === 'failed') await this.paths.remove([this.paths.video(job.coupleId, photoId)]);
    await this.db.update(memories).set({ updatedAt: new Date() }).where(eq(memories.id, memoryId));
    const memory = await getMemory(this.db, this.publicUrl, job.coupleId, memoryId);
    if (memory) this.bus.publish(job.coupleId, 'memory.updated', memory);
  }
}
