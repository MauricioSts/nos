// Web Push: guarda as inscrições de cada aparelho e manda as notificações (memória nova, fotos novas, comentário).
import { and, eq } from 'drizzle-orm';
import webpush from 'web-push';
import type { Db } from '../db/index.js';
import { couples, members, memories, pushSubscriptions, ratings } from '../db/schema.js';

export interface PushPayload {
  title: string;
  body: string;
  /** caminho aberto ao tocar na notificação */
  url: string;
  /** notificações com a mesma tag se substituem no aparelho */
  tag?: string;
}

/** Quem entrega de fato (web-push em produção; um fake nos testes). */
export interface PushSender {
  send(sub: { endpoint: string; p256dh: string; auth: string }, payload: string): Promise<void>;
}

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** Erro do push service dizendo que a inscrição não existe mais. */
const isGone = (err: unknown) => {
  const status = (err as { statusCode?: number } | null)?.statusCode;
  return status === 404 || status === 410;
};

export function webPushSender(cfg: VapidConfig): PushSender {
  webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
  return {
    async send(sub, payload) {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
        { TTL: 60 * 60 * 24, urgency: 'normal' },
      );
    },
  };
}

/** Espera depois do último ajuste no comentário antes de avisar (o front salva enquanto a pessoa digita). */
export const COMMENT_DEBOUNCE_MS = 15_000;

export class PushService {
  private readonly pending = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly db: Db,
    private readonly sender: PushSender | null,
    readonly publicKey: string | null,
    private readonly log: (msg: string, err?: unknown) => void = () => {},
    private readonly debounceMs = COMMENT_DEBOUNCE_MS,
  ) {}

  get enabled() {
    return this.sender !== null && this.publicKey !== null;
  }

  async sendToUser(userId: string, payload: PushPayload): Promise<number> {
    if (!this.sender) return 0;
    const subs = await this.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    const body = JSON.stringify(payload);
    let delivered = 0;
    await Promise.all(
      subs.map(async (sub) => {
        try {
          await this.sender!.send(sub, body);
          delivered++;
        } catch (err) {
          if (isGone(err)) {
            await this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
          } else {
            this.log('falha ao mandar push', err);
          }
        }
      }),
    );
    return delivered;
  }

  /**
   * Agenda o aviso "fulano comentou" pra quem criou a memória. Cada novo ajuste do mesmo comentário
   * reinicia a espera; quando dispara, relê o banco e só avisa se o comentário ainda existir.
   */
  scheduleCommentNotice(memoryId: string, commenterSide: 'a' | 'b'): void {
    if (!this.enabled) return;
    const key = `${memoryId}:${commenterSide}`;
    const old = this.pending.get(key);
    if (old) clearTimeout(old);
    const timer = setTimeout(() => {
      this.pending.delete(key);
      this.sendCommentNotice(memoryId, commenterSide).catch((err) => this.log('falha no aviso de comentário', err));
    }, this.debounceMs);
    timer.unref();
    this.pending.set(key, timer);
  }

  /** Dispara agora o que estiver pendente (usado nos testes e ao encerrar). */
  async flush(): Promise<void> {
    const keys = [...this.pending.keys()];
    for (const key of keys) {
      clearTimeout(this.pending.get(key)!);
      this.pending.delete(key);
    }
    await Promise.all(
      keys.map((key) => {
        const [memoryId, side] = key.split(':') as [string, 'a' | 'b'];
        return this.sendCommentNotice(memoryId, side).catch((err) => this.log('falha no aviso de comentário', err));
      }),
    );
  }

  cancelAll(): void {
    for (const t of this.pending.values()) clearTimeout(t);
    this.pending.clear();
  }

  /** Avisa a outra pessoa do casal que saiu memória nova. Não espera: a memória já nasce completa. */
  notifyNewMemory(memoryId: string): void {
    if (!this.enabled) return;
    this.sendNewMemoryNotice(memoryId).catch((err) => this.log('falha no aviso de memória nova', err));
  }

  async sendNewMemoryNotice(memoryId: string): Promise<number> {
    const [memory] = await this.db.select().from(memories).where(eq(memories.id, memoryId));
    if (!memory) return 0;
    const sides = await this.db.select().from(members).where(eq(members.coupleId, memory.coupleId));
    const partner = sides.find((m) => m.side !== memory.createdBy);
    if (!partner) return 0;
    const [couple] = await this.db.select().from(couples).where(eq(couples.id, memory.coupleId));
    const name = couple ? (memory.createdBy === 'a' ? couple.nameA : couple.nameB) : 'Seu amor';
    return this.sendToUser(partner.userId, {
      title: `${name} criou uma memória nova`,
      body: memory.place ? `“${memory.title}” · ${memory.place}` : `“${memory.title}”`,
      url: `/memorias?m=${memoryId}`,
      tag: `memory:${memoryId}`,
    });
  }

  /** Avisa a outra pessoa do casal que entraram fotos/vídeos numa memória, seja de quem for a memória. */
  notifyNewMedia(memoryId: string, adderSide: 'a' | 'b', added: { photos: number; videos: number }): void {
    if (!this.enabled) return;
    this.sendNewMediaNotice(memoryId, adderSide, added).catch((err) => this.log('falha no aviso de fotos novas', err));
  }

  private async sendNewMediaNotice(
    memoryId: string,
    adderSide: 'a' | 'b',
    added: { photos: number; videos: number },
  ): Promise<void> {
    const [memory] = await this.db.select().from(memories).where(eq(memories.id, memoryId));
    if (!memory) return;
    const sides = await this.db.select().from(members).where(eq(members.coupleId, memory.coupleId));
    const partner = sides.find((m) => m.side !== adderSide);
    if (!partner) return;
    const [couple] = await this.db.select().from(couples).where(eq(couples.id, memory.coupleId));
    const name = couple ? (adderSide === 'a' ? couple.nameA : couple.nameB) : 'Seu amor';
    const parts: string[] = [];
    if (added.photos) parts.push(added.photos === 1 ? '1 foto' : `${added.photos} fotos`);
    if (added.videos) parts.push(added.videos === 1 ? '1 vídeo' : `${added.videos} vídeos`);
    await this.sendToUser(partner.userId, {
      title: `${name} adicionou ${parts.join(' e ')}`,
      body: memory.place ? `“${memory.title}” · ${memory.place}` : `“${memory.title}”`,
      url: `/memorias?m=${memoryId}`,
      tag: `media:${memoryId}:${adderSide}`,
    });
  }

  private async sendCommentNotice(memoryId: string, commenterSide: 'a' | 'b'): Promise<void> {
    const [memory] = await this.db.select().from(memories).where(eq(memories.id, memoryId));
    if (!memory || memory.createdBy === commenterSide) return;
    const [rating] = await this.db
      .select()
      .from(ratings)
      .where(and(eq(ratings.memoryId, memoryId), eq(ratings.side, commenterSide)));
    const note = rating?.note?.trim();
    if (!note) return;

    const sides = await this.db.select().from(members).where(eq(members.coupleId, memory.coupleId));
    const owner = sides.find((m) => m.side === memory.createdBy);
    if (!owner) return;
    const [couple] = await this.db.select().from(couples).where(eq(couples.id, memory.coupleId));
    const name = couple ? (commenterSide === 'a' ? couple.nameA : couple.nameB) : 'Seu amor';

    await this.sendToUser(owner.userId, {
      title: `${name} comentou em “${memory.title}”`,
      body: note.length > 140 ? `${note.slice(0, 139)}…` : note,
      url: `/memorias?m=${memoryId}`,
      tag: `comment:${memoryId}:${commenterSide}`,
    });
  }
}
