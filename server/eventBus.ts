import crypto from 'node:crypto';
import type { WsEvent } from './types.js';

export type EventHandler = (matchId: string, event: WsEvent) => void;

export interface EventBus {
  readonly mode: 'local' | 'redis';
  readonly instanceId: string;
  start(): Promise<void>;
  publish(matchId: string, event: WsEvent): Promise<void>;
  subscribe(handler: EventHandler): void;
  close(): Promise<void>;
}

/**
 * Default zero-dependency in-process event bus.
 */
export class LocalEventBus implements EventBus {
  readonly mode = 'local' as const;
  readonly instanceId = crypto.randomUUID().slice(0, 8);
  private handlers: EventHandler[] = [];

  async start(): Promise<void> {
    // Nothing to connect locally
  }

  async publish(matchId: string, event: WsEvent): Promise<void> {
    for (const h of this.handlers) {
      h(matchId, event);
    }
  }

  subscribe(handler: EventHandler): void {
    this.handlers.push(handler);
  }

  async close(): Promise<void> {
    this.handlers = [];
  }
}

/**
 * G1: Redis Pub/Sub event bus for horizontal scaling across multiple WebSocket hub instances.
 * Falls back cleanly if disconnected and tags messages with instanceId so local fan-out
 * isn't duplicated while every sibling instance fans out to its own connected clients.
 */
export class RedisEventBus implements EventBus {
  readonly mode = 'redis' as const;
  readonly instanceId = crypto.randomUUID().slice(0, 8);
  private handlers: EventHandler[] = [];
  private pubClient: {
    connect(): Promise<unknown>;
    publish(channel: string, message: string): Promise<number>;
    quit(): Promise<unknown>;
    on(event: string, listener: (...args: unknown[]) => void): void;
  } | null = null;
  private subClient: {
    connect(): Promise<unknown>;
    pSubscribe(pattern: string, listener: (message: string, channel: string) => void): Promise<unknown>;
    quit(): Promise<unknown>;
    on(event: string, listener: (...args: unknown[]) => void): void;
  } | null = null;

  constructor(private readonly redisUrl: string) {}

  async start(): Promise<void> {
    const { createClient } = await import('redis');
    const pub = createClient({ url: this.redisUrl });
    const sub = pub.duplicate();

    pub.on('error', (err) => {
      console.error('[RedisEventBus pub error]', err);
    });
    sub.on('error', (err) => {
      console.error('[RedisEventBus sub error]', err);
    });

    await pub.connect();
    await sub.connect();

    await sub.pSubscribe('krikbuzz:match:*', (rawMessage, channel) => {
      try {
        const envelope = JSON.parse(rawMessage) as {
          origin: string;
          matchId: string;
          event: WsEvent;
        };
        // Skip our own origin because publish() already delivered locally for <1ms latency
        if (envelope.origin === this.instanceId) return;
        const matchId =
          envelope.matchId || channel.replace('krikbuzz:match:', '');
        for (const h of this.handlers) {
          h(matchId, envelope.event);
        }
      } catch (err) {
        console.error('[RedisEventBus parse error]', err);
      }
    });

    this.pubClient = pub as unknown as typeof this.pubClient;
    this.subClient = sub as unknown as typeof this.subClient;
    console.log(`[EventBus] Connected to Redis pub/sub (instance=${this.instanceId})`);
  }

  async publish(matchId: string, event: WsEvent): Promise<void> {
    // Deliver locally first for sub-millisecond fan-out
    for (const h of this.handlers) {
      h(matchId, event);
    }
    if (this.pubClient) {
      try {
        await this.pubClient.publish(
          `krikbuzz:match:${matchId}`,
          JSON.stringify({ origin: this.instanceId, matchId, event })
        );
      } catch (err) {
        console.error('[RedisEventBus publish error]', err);
      }
    }
  }

  subscribe(handler: EventHandler): void {
    this.handlers.push(handler);
  }

  async close(): Promise<void> {
    try {
      await this.subClient?.quit();
      await this.pubClient?.quit();
    } catch {
      // ignore close errors
    }
  }
}

export async function createEventBus(redisUrl: string | null): Promise<EventBus> {
  if (!redisUrl) return new LocalEventBus();
  try {
    const bus = new RedisEventBus(redisUrl);
    await bus.start();
    return bus;
  } catch (err) {
    console.warn(
      `[EventBus] Failed to connect to Redis (${redisUrl}), falling back to local bus:`,
      err instanceof Error ? err.message : err
    );
    return new LocalEventBus();
  }
}
