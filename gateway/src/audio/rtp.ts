/**
 * Minimalni RTP endpoint za Asterisk `externalMedia`.
 *
 * Zašto vlastita implementacija: potrebno nam je samo mono PCM16 (slin) u oba
 * smjera, simetričan UDP socket i učenje payload type-a. `dgram` + mali parser
 * je pouzdaniji od teških RTP biblioteka i lakše se prati u logu.
 *
 * Ključne pojedinosti:
 *  - jedan UDP socket za slanje i primanje (symetric RTP; Asterisk šalje tamo
 *    odakle je dobio paket, a mi odgovaramo na adresu iz prvog paketa)
 *  - payload type se UČI iz prvog paketa koji dođe od Asteriska (za `slin`
 *    ne postoji statički PT; Asterisk koristi dinamički i isti očekuje nazad)
 *  - do tada se odlazni audio kratko drži u redu (max ~200 ms)
 */
import dgram from 'node:dgram';
import { EventEmitter } from 'node:events';
import { logger } from '../util/logger.ts';

const log = logger('rtp');

const RTP_HEADER_LEN = 12;
const FALLBACK_PT = 0; // PCMU — Asterisk ignorise PT kada je format kanala fiksiran
const MAX_HOLDBACK_MS = 200;

export type RtpCodec = 'ulaw' | 'slin';

export interface RtpOptions {
  port: number;
  sampleRate: number;
  frameMs: number;
  /** ulaw = G.711 PCMU (PT 0, fiksno) — preporučeno; slin = 16-bit linearni */
  codec?: RtpCodec;
}

export class RtpEndpoint extends EventEmitter {
  readonly port: number;
  readonly sampleRate: number;
  readonly samplesPerFrame: number;
  readonly frameBytes: number;
  readonly codec: RtpCodec;

  private socket: dgram.Socket | null = null;
  private remote: { address: string; port: number } | null = null;
  private payloadType: number | null = null;
  private seq = Math.floor(Math.random() * 0xffff);
  private timestamp = Math.floor(Math.random() * 0xffffffff);
  private ssrc = Math.floor(Math.random() * 0xffffffff);
  private holdback: Buffer[] = [];
  private holdbackBytes = 0;
  private holdbackTimer: NodeJS.Timeout | null = null;
  private closed = false;
  private noRemoteWarned = false;

  /** statistika za dashboard */
  stats = {
    packetsIn: 0,
    packetsOut: 0,
    bytesIn: 0,
    bytesOut: 0,
    lastInboundAt: 0,
    lastOutboundAt: 0,
    payloadType: null as number | null,
  };

  constructor(opts: RtpOptions) {
    super();
    this.port = opts.port;
    this.sampleRate = opts.sampleRate;
    this.codec = opts.codec ?? 'ulaw';
    this.samplesPerFrame = Math.round((opts.sampleRate * opts.frameMs) / 1000);
    // ulaw = 1 bajt po uzorku, slin = 2 bajta po uzorku
    this.frameBytes = this.samplesPerFrame * (this.codec === 'ulaw' ? 1 : 2);
    if (this.codec === 'ulaw') {
      // PCMU ima statički payload type 0 — nema učenja ni čekanja
      this.payloadType = 0;
      this.stats.payloadType = 0;
    }
  }

  /** Da li smo naučili adresu Asteriskovog RTP porta (audio put uspostavljen). */
  get remoteLearned(): boolean {
    return this.remote !== null;
  }

  async start(): Promise<void> {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: false });
    this.socket = socket;
    socket.on('error', (err) => {
      log.error(`RTP socket greška na portu ${this.port}: ${err.message}`);
      this.emit('error', err);
    });
    socket.on('message', (msg, rinfo) => this.onPacket(msg, rinfo));

    await new Promise<void>((resolve, reject) => {
      const onErr = (err: Error) => reject(err);
      socket.once('error', onErr);
      socket.bind(this.port, '0.0.0.0', () => {
        socket.off('error', onErr);
        resolve();
      });
    });
    log.info(
      `RTP endpoint sluša na UDP ${this.port} (${this.sampleRate} Hz, ${this.codec.toUpperCase()}, ` +
        `${this.frameBytes} B / ${this.samplesPerFrame} uzoraka po kadru)`,
    );
  }

  private onPacket(msg: Buffer, rinfo: dgram.RemoteInfo): void {
    if (msg.length <= RTP_HEADER_LEN) return;
    const parsed = parseRtp(msg);
    if (!parsed) return;

    // Nauči odakle dolazi audio (Asterisk) i koji PT koristi
    if (!this.remote) {
      this.remote = { address: rinfo.address, port: rinfo.port };
      log.info(`RTP izvor naučen: ${rinfo.address}:${rinfo.port}, payload type ${parsed.payloadType}`);
      // Sada možemo poslati audio koji je čekao
      if (this.payloadType !== null) this.flushHoldback();
    }
    if (this.payloadType === null) {
      this.payloadType = parsed.payloadType;
      this.stats.payloadType = parsed.payloadType;
      this.flushHoldback();
    }

    this.stats.packetsIn++;
    this.stats.bytesIn += parsed.payload.length;
    this.stats.lastInboundAt = Date.now();
    this.emit('audio', parsed.payload, parsed);
  }

  /**
   * Pošalji već kodiran payload (ulaw ili PCM16, zavisno od codec-a).
   * Buffer se sam reže na 20 ms kadrove.
   *
   * VAŽNO: dok ne znamo adresu Asteriskovog RTP porta (dolazi iz prvog paketa
   * koji Asterisk pošalje — simetrični RTP), odlazni audio se kratko drži u
   * redu. U praksi to traje 20-60 ms jer softphone odmah šalje tišinu.
   */
  send(input: Buffer): void {
    if (this.closed || input.length === 0) return;
    // Nepun kadar iz prethodnog poziva se dopunjava novim podacima
    const pcm = this.pendingTail.length ? Buffer.concat([this.pendingTail, input]) : input;
    this.pendingTail = Buffer.alloc(0);

    if (!this.remote) {
      this.holdback.push(pcm);
      this.holdbackBytes += pcm.length;
      if (this.holdbackBytes > this.frameBytes * 100) this.holdback = []; // max ~2 s
      if (!this.noRemoteWarned) {
        this.noRemoteWarned = true;
        log.debug(`Port ${this.port}: čekam prvi RTP od Asteriska da naučim adresu (držim odlazni audio).`);
      }
      return;
    }

    if (this.payloadType === null) {
      // Još ne znamo PT — kratko zadrži audio (tipično <40 ms)
      this.holdback.push(pcm);
      this.holdbackBytes += pcm.length;
      if (!this.holdbackTimer) {
        this.holdbackTimer = setTimeout(() => {
          this.payloadType = FALLBACK_PT;
          this.stats.payloadType = FALLBACK_PT;
          log.warn(`Payload type nije naučen u ${MAX_HOLDBACK_MS} ms — koristim ${FALLBACK_PT}.`);
          this.flushHoldback();
        }, MAX_HOLDBACK_MS);
      }
      // Zaštita od nekontrolisanog rasta
      if (this.holdbackBytes > this.frameBytes * 50) this.holdback = [];
      return;
    }
    this.sendFrames(pcm);
  }

  private flushHoldback(): void {
    if (this.holdbackTimer) {
      clearTimeout(this.holdbackTimer);
      this.holdbackTimer = null;
    }
    if (this.holdback.length === 0) return;
    const all = Buffer.concat(this.holdback);
    this.holdback = [];
    this.holdbackBytes = 0;
    this.sendFrames(all);
  }

  private sendFrames(pcm: Buffer): void {
    const socket = this.socket;
    if (!socket || !this.remote || this.payloadType === null) return;

    // ostatak (nepun kadar) čuvamo do sljedećeg poziva — nema curenja uzoraka
    let offset = 0;
    while (this.frameBytes <= pcm.length - offset) {
      const payload = pcm.subarray(offset, offset + this.frameBytes);
      offset += this.frameBytes;
      const packet = buildRtp({
        payloadType: this.payloadType,
        seq: this.seq,
        timestamp: this.timestamp,
        ssrc: this.ssrc,
        payload,
      });
      this.seq = (this.seq + 1) & 0xffff;
      this.timestamp = (this.timestamp + this.samplesPerFrame) >>> 0;
      socket.send(packet, this.remote.port, this.remote.address, (err) => {
        if (err) log.warn(`RTP send greška: ${err.message}`);
      });
      this.stats.packetsOut++;
      this.stats.bytesOut += payload.length;
      this.stats.lastOutboundAt = Date.now();
    }
    if (offset < pcm.length) {
      this.pendingTail = pcm.subarray(offset);
    }
  }

  /** Nepun kadar (manje od frameBytes) koji čeka sljedeći send(). */
  private pendingTail: Buffer = Buffer.alloc(0);

  close(): void {
    this.closed = true;
    if (this.holdbackTimer) clearTimeout(this.holdbackTimer);
    try {
      this.socket?.close();
    } catch {
      /* već zatvoren */
    }
    this.socket = null;
    this.removeAllListeners();
  }
}

export interface ParsedRtp {
  payloadType: number;
  seq: number;
  timestamp: number;
  ssrc: number;
  payload: Buffer;
}

export function parseRtp(buf: Buffer): ParsedRtp | null {
  if (buf.length < RTP_HEADER_LEN) return null;
  const version = buf[0] >> 6;
  if (version !== 2) return null;
  const hasPadding = (buf[0] & 0x20) !== 0;
  const hasExtension = (buf[0] & 0x10) !== 0;
  const csrcCount = buf[0] & 0x0f;
  const marker = (buf[1] >> 7) & 1;
  const payloadType = buf[1] & 0x7f;
  const seq = buf.readUInt16BE(2);
  const timestamp = buf.readUInt32BE(4);
  const ssrc = buf.readUInt32BE(8);

  let headerLen = RTP_HEADER_LEN + csrcCount * 4;
  if (hasExtension) {
    if (buf.length < headerLen + 4) return null;
    const extWords = buf.readUInt16BE(headerLen + 2);
    headerLen += 4 + extWords * 4;
  }
  if (buf.length < headerLen) return null;

  let end = buf.length;
  if (hasPadding) {
    const padding = buf[end - 1];
    end -= padding;
    if (end <= headerLen) return null;
  }

  return { payloadType, seq, timestamp, ssrc, payload: buf.subarray(headerLen, end) };
}

export function buildRtp(p: {
  payloadType: number;
  seq: number;
  timestamp: number;
  ssrc: number;
  payload: Buffer;
  marker?: boolean;
}): Buffer {
  const header = Buffer.alloc(RTP_HEADER_LEN);
  header[0] = 0x80; // V=2, P=0, X=0, CC=0
  header[1] = (p.marker ? 0x80 : 0x00) | (p.payloadType & 0x7f);
  header.writeUInt16BE(p.seq & 0xffff, 2);
  header.writeUInt32BE(p.timestamp >>> 0, 4);
  header.writeUInt32BE(p.ssrc >>> 0, 8);
  return Buffer.concat([header, p.payload]);
}
