/**
 * ARI (Asterisk REST Interface) klijent.
 *  - REST dio: kontroliše kanale i bridge-ove
 *  - WebSocket dio: prima Stasis događaje (StasisStart, ChannelDestroyed, ...)
 *
 * Namjerno bez vanjskih HTTP klijenata (global fetch) i sa jednim WS konektom.
 */
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { logger } from '../util/logger.ts';
import type { GatewayConfig } from '../config/index.ts';

const log = logger('ari');

export interface AriEvent {
  type: string;
  timestamp?: string;
  application?: string;
  channel?: AriChannel;
  [key: string]: unknown;
}

export interface AriChannel {
  id: string;
  name: string;
  state: string;
  caller: { name: string; number: string };
  connected?: { name: string; number: string };
  dialplan?: { exten: string; context: string };
  creationtime?: string;
}

export interface AriBridge {
  id: string;
  technology?: string;
  bridge_type?: string;
  channels?: string[];
}

export class AriError extends Error {
  status: number;
  body: string;
  constructor(status: number, path: string, body: string) {
    super(`ARI ${status} na ${path}: ${body.slice(0, 400)}`);
    this.status = status;
    this.body = body;
  }
}

export type AriConnectionState = 'connected' | 'connecting' | 'disconnected';

export class AriClient extends EventEmitter {
  private cfg: GatewayConfig['ari'];
  private ws?: WebSocket;
  private reconnectDelay = 1000;
  private closedByUs = false;
  private authHeader: string;
  state: AriConnectionState = 'disconnected';
  lastError: string | null = null;

  constructor(cfg: GatewayConfig['ari']) {
    super();
    this.cfg = cfg;
    this.authHeader = `Basic ${Buffer.from(`${cfg.username}:${cfg.password}`).toString('base64')}`;
  }

  // ---------------------------------------------------------------- REST ----
  async request<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    const url = `${this.cfg.url}${path}`;
    const init: RequestInit = {
      method,
      headers: {
        Authorization: this.authHeader,
        'Content-Type': 'application/json',
      },
    };
    if (body !== undefined) init.body = JSON.stringify(body);

    const res = await fetch(url, init);
    const text = await res.text();
    if (!res.ok) throw new AriError(res.status, path, text);
    return (text ? JSON.parse(text) : undefined) as T;
  }

  // ------------------------------------------------------------- events ----
  connectEvents(): void {
    if (this.ws) return;
    this.closedByUs = false;
    const wsUrl = `${this.cfg.url.replace(/^http/, 'ws')}/events?app=${encodeURIComponent(this.cfg.app)}&subscribeAll=true`;
    this.state = 'connecting';
    log.info(`Spajam ARI WebSocket: ${wsUrl.replace(/\/\/[^@/]*@/, '//')}`);

    const ws = new WebSocket(wsUrl, {
      headers: { Authorization: this.authHeader },
      handshakeTimeout: 10000,
    });
    this.ws = ws;

    ws.on('open', () => {
      this.state = 'connected';
      this.reconnectDelay = 1000;
      this.lastError = null;
      log.info('ARI WebSocket povezan.');
      this.emit('state', this.state);
    });

    ws.on('message', (data: WebSocket.RawData) => {
      let event: AriEvent;
      try {
        event = JSON.parse(data.toString()) as AriEvent;
      } catch {
        return;
      }
      this.emit('event', event);
      this.emit(`event:${event.type}`, event);
    });

    ws.on('error', (err: Error) => {
      this.lastError = err.message;
      log.warn(`ARI WS greška: ${err.message}`);
    });

    ws.on('close', (code: number, reason: Buffer) => {
      this.state = 'disconnected';
      this.emit('state', this.state);
      this.ws = undefined;
      if (this.closedByUs) return;
      log.warn(`ARI WS zatvoren (${code} ${reason.toString() || 'bez razloga'}). Reconnect za ${this.reconnectDelay}ms.`);
      setTimeout(() => this.connectEvents(), this.reconnectDelay);
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, 15000);
    });
  }

  disconnect(): void {
    this.closedByUs = true;
    this.ws?.close();
    this.ws = undefined;
  }

  // ------------------------------------------------------- call control ----
  async answer(channelId: string): Promise<void> {
    await this.request('POST', `/channels/${encodeURIComponent(channelId)}/answer`);
  }

  async hangup(channelId: string, reason = 'normal'): Promise<void> {
    await this.request('DELETE', `/channels/${encodeURIComponent(channelId)}?reason=${encodeURIComponent(reason)}`);
  }

  async createBridge(type: 'mixing' | 'holding' = 'mixing'): Promise<AriBridge> {
    return this.request<AriBridge>('POST', '/bridges', {
      type,
      name: `giga-${Date.now()}`,
    });
  }

  async deleteBridge(bridgeId: string): Promise<void> {
    await this.request('DELETE', `/bridges/${encodeURIComponent(bridgeId)}`);
  }

  async addChannelToBridge(bridgeId: string, channelId: string): Promise<void> {
    await this.request('POST', `/bridges/${encodeURIComponent(bridgeId)}/addChannel`, { channel: channelId });
  }

  async removeChannelFromBridge(bridgeId: string, channelId: string): Promise<void> {
    await this.request('POST', `/bridges/${encodeURIComponent(bridgeId)}/removeChannel`, { channel: channelId });
  }

  /**
   * External Media kanal: Asterisk nam šalje RTP na external_host i prima RTP od nas.
   * format=slin => Asterisk nam daje DEKODIRANI PCM16 8 kHz mono (bez G.711 u Node-u).
   */
  async createExternalMedia(opts: {
    externalHost: string;
    format?: string;
    encapsulation?: 'rtp';
    transport?: 'udp';
    direction?: 'both' | 'in' | 'out';
  }): Promise<AriChannel> {
    return this.request<AriChannel>('POST', '/channels/externalMedia', {
      app: this.cfg.app,
      external_host: opts.externalHost,
      format: opts.format ?? 'slin',
      encapsulation: opts.encapsulation ?? 'rtp',
      transport: opts.transport ?? 'udp',
      direction: opts.direction ?? 'both',
    });
  }

  async continueInDialplan(channelId: string, context?: string, extension?: string, priority?: number): Promise<void> {
    await this.request('POST', `/channels/${encodeURIComponent(channelId)}/continue`, {
      context,
      extension,
      priority,
    });
  }

  async play(channelId: string, media: string): Promise<{ id: string }> {
    return this.request('POST', `/channels/${encodeURIComponent(channelId)}/play`, { media });
  }

  // ----------------------------------------------------------- statuses ----
  async ping(): Promise<{ ok: boolean; version?: string; startup_time?: string; error?: string }> {
    try {
      const info = await this.request<{ system: { version: string }; status?: { startup_time?: string } }>(
        'GET',
        '/asterisk/info',
      );
      return { ok: true, version: info.system?.version, startup_time: info.status?.startup_time };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async listEndpoints(): Promise<Array<{ technology: string; resource: string; state: string; channel_ids?: string[] }>> {
    return this.request('GET', '/endpoints');
  }

  async listChannels(): Promise<AriChannel[]> {
    return this.request('GET', '/channels');
  }
}
