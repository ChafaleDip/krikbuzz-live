import type { Server as HttpServer, IncomingMessage } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { KrikbuzzDB } from './db.js';
import type { EventBus } from './eventBus.js';
import type { WsEvent } from './types.js';
import { computeScorecard } from './cricket.js';

interface HubClient {
  ws: WebSocket;
  matchId: string;
  state: 'replaying' | 'live';
  lastSentSeq: number;
  buffer: WsEvent[];
  isAlive: boolean;
}

export class WsHub {
  private wss: WebSocketServer;
  private clientsByMatch = new Map<string, Set<HubClient>>();
  private heartbeatTimer: ReturnType<typeof setInterval>;

  constructor(
    httpServer: HttpServer,
    private readonly db: KrikbuzzDB,
    private readonly eventBus: EventBus
  ) {
    this.wss = new WebSocketServer({ noServer: true });

    httpServer.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      if (url.pathname !== '/ws') {
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss.emit('connection', ws, req);
      });
    });

    this.wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
      this.handleConnection(ws, req);
    });

    this.eventBus.subscribe((matchId, event) => {
      this.fanOutLocal(matchId, event);
    });

    // Heartbeat sweep to clean up half-open mobile connections
    this.heartbeatTimer = setInterval(() => {
      for (const set of this.clientsByMatch.values()) {
        for (const client of set) {
          if (!client.isAlive) {
            client.ws.terminate();
            set.delete(client);
            continue;
          }
          client.isAlive = false;
          try {
            client.ws.ping();
          } catch {
            set.delete(client);
          }
        }
      }
    }, 30_000);
    this.heartbeatTimer.unref?.();
  }

  private addClient(client: HubClient): void {
    let set = this.clientsByMatch.get(client.matchId);
    if (!set) {
      set = new Set();
      this.clientsByMatch.set(client.matchId, set);
    }
    set.add(client);
  }

  private removeClient(client: HubClient): void {
    const set = this.clientsByMatch.get(client.matchId);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) {
      this.clientsByMatch.delete(client.matchId);
    }
  }

  private sendJson(client: HubClient, payload: WsEvent): void {
    if (client.ws.readyState !== WebSocket.OPEN) return;
    try {
      client.ws.send(JSON.stringify(payload));
    } catch {
      this.removeClient(client);
    }
  }

  private handleConnection(ws: WebSocket, req: IncomingMessage): void {
    const url = new URL(req.url ?? '/ws', `http://${req.headers.host ?? 'localhost'}`);
    const matchId = (url.searchParams.get('matchId') ?? 'demo').trim() || 'demo';
    const sinceParam = url.searchParams.get('since');
    const parsedSince =
      sinceParam !== null && sinceParam.trim() !== ''
        ? Math.max(0, Math.floor(Number(sinceParam)))
        : null;
    const since = parsedSince !== null && Number.isFinite(parsedSince) ? parsedSince : null;

    const client: HubClient = {
      ws,
      matchId,
      state: 'replaying',
      lastSentSeq: since ?? 0,
      buffer: [],
      isAlive: true,
    };

    this.addClient(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('close', () => {
      this.removeClient(client);
    });

    ws.on('error', () => {
      this.removeClient(client);
    });

    // Optional client-initiated catch-up message
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; since?: number };
        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', serverTime: new Date().toISOString() }));
        } else if (msg.type === 'sync' && typeof msg.since === 'number') {
          this.replayForClient(client, Math.max(0, Math.floor(msg.since)));
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    this.sendJson(client, {
      type: 'connected',
      matchId,
      since: since ?? -1,
      serverTime: new Date().toISOString(),
      instanceId: this.eventBus.instanceId,
    });

    // Step 1: If client requested replay via ?since=<seq>, send every missed ball in strict seq order
    if (since !== null) {
      this.replayForClient(client, since);
    } else {
      // No since parameter: start from current live head so new viewers don't get flooded
      const match = this.db.getMatch(matchId);
      client.lastSentSeq = match ? match.lastSeq : 0;
      client.state = 'live';
      client.buffer = [];
    }
  }

  /**
   * Race-free replay-then-live protocol:
   * 1. Client stays in 'replaying' mode while missed balls are read from persistent storage.
   * 2. Any live events emitted during the read are buffered into client.buffer.
   * 3. Replayed balls are sent in strict ascending seq order, updating lastSentSeq.
   * 4. Buffered live events are flushed, skipping any ball with seq <= lastSentSeq.
   * 5. Client transitions to 'live' mode.
   */
  private replayForClient(client: HubClient, since: number): void {
    client.state = 'replaying';
    client.lastSentSeq = since;

    const match = this.db.getMatch(client.matchId);
    if (match) {
      const missedBalls = this.db.getBallsSince(client.matchId, since);
      const currentCycleBalls = this.db.getCycleBalls(client.matchId, match.currentCycle);
      const latestScorecard = computeScorecard(match, currentCycleBalls);

      for (const ball of missedBalls) {
        if (client.ws.readyState !== WebSocket.OPEN) break;
        if (ball.seq <= client.lastSentSeq) continue;

        const { id: _id, ...ballFields } = ball;
        this.sendJson(client, {
          type: 'ball',
          replayed: true,
          ...ballFields,
          scorecard: latestScorecard,
        });
        client.lastSentSeq = ball.seq;
      }
    }

    // Flush live events that arrived during replay, deduplicating by seq
    const pending = client.buffer;
    client.buffer = [];
    for (const event of pending) {
      if (event.type === 'ball') {
        if (event.seq <= client.lastSentSeq) continue;
        client.lastSentSeq = event.seq;
      }
      this.sendJson(client, event);
    }

    client.state = 'live';
  }

  /**
   * Pre-serializes the event once and fans out to every connected live socket
   * subscribed to matchId for sub-millisecond delivery even under high concurrency.
   */
  private fanOutLocal(matchId: string, event: WsEvent): void {
    const clients = this.clientsByMatch.get(matchId);
    if (!clients || clients.size === 0) return;

    const serialized = JSON.stringify(event);

    for (const client of clients) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        clients.delete(client);
        continue;
      }
      if (client.state === 'replaying') {
        client.buffer.push(event);
        continue;
      }
      if (event.type === 'ball') {
        if (event.seq <= client.lastSentSeq) continue;
        client.lastSentSeq = event.seq;
      }
      try {
        client.ws.send(serialized);
      } catch {
        clients.delete(client);
      }
    }
  }

  async broadcast(matchId: string, event: WsEvent): Promise<void> {
    await this.eventBus.publish(matchId, event);
  }

  getStats(): {
    totalConnections: number;
    byMatch: Record<string, number>;
    instanceId: string;
    busMode: string;
  } {
    const byMatch: Record<string, number> = {};
    let total = 0;
    for (const [matchId, set] of this.clientsByMatch.entries()) {
      byMatch[matchId] = set.size;
      total += set.size;
    }
    return {
      totalConnections: total,
      byMatch,
      instanceId: this.eventBus.instanceId,
      busMode: this.eventBus.mode,
    };
  }

  async close(): Promise<void> {
    clearInterval(this.heartbeatTimer);
    for (const set of this.clientsByMatch.values()) {
      for (const client of set) {
        try {
          client.ws.close(1001, 'Server shutting down');
        } catch {
          // ignore
        }
      }
    }
    this.clientsByMatch.clear();
    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }
}
