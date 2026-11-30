// Pub/sub em memória (uma instância só, sem Redis).
// As conexões ficam indexadas por casal; quem ainda não tem casal fica num "canal pessoal"
// e é movido para o canal do casal assim que cria/entra em um (ver `attachUserToCouple`).

export interface SseClient {
  userId: string;
  send(event: string, data: unknown): void;
  close(): void;
}

export type RealtimeEvent =
  | 'memory.created'
  | 'memory.updated'
  | 'memory.deleted'
  | 'couple.updated'
  | 'member.joined';

export class EventBus {
  private readonly channels = new Map<string, Set<SseClient>>();
  private readonly channelOf = new Map<SseClient, string>();

  private static userChannel(userId: string) {
    return `user:${userId}`;
  }

  /** Registra uma conexão no canal do casal (ou no canal pessoal se `coupleId` for null). */
  add(client: SseClient, coupleId: string | null): void {
    const key = coupleId ?? EventBus.userChannel(client.userId);
    let set = this.channels.get(key);
    if (!set) {
      set = new Set();
      this.channels.set(key, set);
    }
    set.add(client);
    this.channelOf.set(client, key);
  }

  remove(client: SseClient): void {
    const key = this.channelOf.get(client);
    if (!key) return;
    this.channelOf.delete(client);
    const set = this.channels.get(key);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) this.channels.delete(key);
  }

  /** Move as conexões abertas de um usuário (sem casal) para o canal do casal. */
  attachUserToCouple(userId: string, coupleId: string): void {
    const set = this.channels.get(EventBus.userChannel(userId));
    if (!set) return;
    for (const client of [...set]) {
      this.remove(client);
      this.add(client, coupleId);
    }
  }

  publish(coupleId: string, event: RealtimeEvent, data: unknown): void {
    const set = this.channels.get(coupleId);
    if (!set) return;
    for (const client of set) {
      try {
        client.send(event, data);
      } catch {
        // conexão quebrada: o handler de "close" remove
      }
    }
  }

  connectionCount(coupleId: string): number {
    return this.channels.get(coupleId)?.size ?? 0;
  }

  closeAll(): void {
    for (const client of [...this.channelOf.keys()]) {
      try {
        client.close();
      } catch {
        // ignora
      }
      this.remove(client);
    }
  }
}
