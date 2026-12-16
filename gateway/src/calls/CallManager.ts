/**
 * Upravljanje pozivima: sluša Stasis događaje i vodi CallSession instance.
 * Jedno mjesto gdje se zna koji pozivi su aktivni i koji RTP portovi su zauzeti.
 */
import { EventEmitter } from 'node:events';
import type { AriClient, AriEvent, AriChannel } from '../ari/client.ts';
import type { GatewayConfig } from '../config/index.ts';
import type { AssistantSettings } from '../config/defaults.ts';
import type { Store } from '../store/db.ts';
import { CallSession } from './CallSession.ts';
import { logger } from '../util/logger.ts';

const log = logger('calls');

export class CallManager extends EventEmitter {
  private sessions = new Map<string, CallSession>();
  private usedPorts = new Set<number>();
  private maxConcurrent: number;
  private ari: AriClient;
  private cfg: GatewayConfig;
  private store: Store;
  private getSettings: () => AssistantSettings;

  constructor(
    ari: AriClient,
    cfg: GatewayConfig,
    store: Store,
    getSettings: () => AssistantSettings,
    maxConcurrent = 5,
  ) {
    super();
    this.ari = ari;
    this.cfg = cfg;
    this.store = store;
    this.getSettings = getSettings;
    this.maxConcurrent = maxConcurrent;
  }

  attach(): void {
    this.ari.on('event', (event: AriEvent) => this.onAriEvent(event));
  }

  /**
   * Počišći kanale koji su ostali od prethodnog rada gateway-a (pad/restart).
   * Zaostali `externalMedia` kanali drže RTP portove i kvare zvuk novih poziva.
   */
  async cleanupStaleMedia(): Promise<number> {
    try {
      const channels = await this.ari.listChannels();
      const stale = channels.filter((c) => c.name?.startsWith('UnicastRTP') || c.name?.startsWith('RTP/'));
      for (const ch of stale) {
        try {
          await this.ari.hangup(ch.id, 'normal');
          log.info(`Počišćen zaostali media kanal ${ch.name}`);
        } catch (err) {
          log.debug(`Ne mogu zatvoriti ${ch.name}: ${(err as Error).message}`);
        }
      }
      return stale.length;
    } catch (err) {
      log.debug(`cleanupStaleMedia: ${(err as Error).message}`);
      return 0;
    }
  }

  active(): CallSession[] {
    return [...this.sessions.values()];
  }

  get(callId: string): CallSession | undefined {
    return this.sessions.get(callId);
  }

  activeSnapshots() {
    return this.active().map((s) => s.snapshot());
  }

  private onAriEvent(event: AriEvent): void {
    switch (event.type) {
      case 'StasisStart':
        void this.onStasisStart(event);
        break;
      case 'ChannelDestroyed':
      case 'StasisEnd': {
        const channelId = event.channel?.id;
        if (!channelId) return;
        for (const session of this.sessions.values()) {
          if (session.channel.id === channelId) {
            void this.finish(session, event.type === 'StasisEnd' ? 'stasis-end' : 'hangup');
          }
        }
        break;
      }
      default:
        break;
    }
  }

  private async onStasisStart(event: AriEvent): Promise<void> {
    const channel = event.channel;
    if (!channel) return;

    // External media kanal takođe ulazi u Stasis — ignorišemo ga.
    if (channel.name?.startsWith('UnicastRTP') || channel.name?.startsWith('RTP/')) {
      log.debug(`Ignorišem media kanal ${channel.name}.`);
      return;
    }
    if (this.sessions.has(channel.id)) return;

    if (this.sessions.size >= this.maxConcurrent) {
      log.warn(`Odbijen poziv ${channel.caller?.number}: dostignut limit od ${this.maxConcurrent} paralelnih poziva.`);
      try {
        await this.ari.play(channel.id, 'sound:im-sorry');
        await this.ari.hangup(channel.id, 'congestion');
      } catch {
        /* ignore */
      }
      return;
    }

    const port = this.allocatePort();
    if (port === null) {
      log.error('Nema slobodnog RTP porta — poziv se odbija.');
      try {
        await this.ari.hangup(channel.id, 'congestion');
      } catch {
        /* ignore */
      }
      return;
    }

    const callId = `call-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const session = new CallSession({
      id: callId,
      channel: channel as AriChannel,
      ari: this.ari,
      cfg: this.cfg,
      settings: this.getSettings(),
      store: this.store,
      rtpPort: port,
    });

    this.sessions.set(channel.id, session);
    session.on('update', (snap) => this.emit('update', snap));
    session.on('transcript', (msg) => this.emit('transcript', msg));
    session.on('tool', (msg) => this.emit('tool', msg));
    session.on('interrupted', () => this.emit('interrupted', { callId, at: Date.now() }));
    session.on('transfer', (reason) => this.emit('transfer', { callId, reason }));
    session.on('inboundLevel', (level: number) => this.emit('level', { callId, level }));
    session.on('ended', (info) => {
      this.usedPorts.delete(port);
      this.sessions.delete(channel.id);
      this.emit('ended', { callId, ...info });
    });

    log.info(`Novi poziv ${callId} od ${channel.caller?.number ?? 'nepoznat'} (RTP ${port}).`);
    this.emit('started', session.snapshot());

    try {
      await session.start();
    } catch (err) {
      log.error(`Poziv ${callId} nije mogao startovati: ${(err as Error).message}`);
      await session.stop('start-failed');
      this.usedPorts.delete(port);
    }
  }

  private async finish(session: CallSession, reason: string): Promise<void> {
    await session.stop(reason);
  }

  /** Završi poziv iz dashboarda. */
  async hangup(callId: string): Promise<boolean> {
    for (const session of this.sessions.values()) {
      if (session.id === callId) {
        await session.hangup();
        return true;
      }
    }
    return false;
  }

  private allocatePort(): number | null {
    for (let p = this.cfg.ari.rtpPortStart; p <= this.cfg.ari.rtpPortEnd; p++) {
      if (!this.usedPorts.has(p)) {
        this.usedPorts.add(p);
        return p;
      }
    }
    return null;
  }

  /** Testni izlazni poziv prema softphone-u (opciono, iz dashboarda). */
  async originate(endpoint: string, callerId = 'GIGA AI'): Promise<string> {
    const res = await this.ari.request<{ id: string }>('POST', '/channels', {
      endpoint,
      app: this.cfg.ari.app,
      appArgs: 'dashboard-test',
      callerId,
      timeout: 30,
    });
    return res.id;
  }

  async shutdown(): Promise<void> {
    for (const session of [...this.sessions.values()]) {
      await session.stop('shutdown');
    }
    this.sessions.clear();
    this.usedPorts.clear();
  }
}
