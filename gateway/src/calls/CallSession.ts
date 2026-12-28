
import { EventEmitter } from 'node:events';
import { createWriteStream, mkdirSync, openSync, writeSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { ulawWavHeader } from '../audio/wav.ts';
import type { AriClient, AriChannel } from '../ari/client.ts';
import type { GatewayConfig } from '../config/index.ts';
import type { AssistantSettings } from '../config/defaults.ts';
import { PcmResampler } from '../audio/resampler.ts';
import { RtpEndpoint } from '../audio/rtp.ts';
import { pcmBufferToUlaw, ulawBufferToPcm } from '../audio/g711.ts';
import { rmsDbfs } from '../audio/pcm.ts';
import { transcribeAccurate } from '../gemini/stt.ts';
import { transcribeBolje } from '../asr/index.ts';
import { GeminiLiveSession, type GeminiToolCall } from '../gemini/live.ts';
import { executeTool, TOOL_DECLARATIONS } from '../gemini/tools.ts';
import { buildRuleReminder, buildRulesBlock } from '../gemini/rules.ts';
import type { Store } from '../store/db.ts';
import { logger } from '../util/logger.ts';

const log = logger('call');

const BOJE_RIJECI = [
  'bijel', 'crn', 'siv', 'smed', 'smedj', 'plav', 'zelen', 'crven', 'zut', 'roza', 'rozi',
  'bez', 'krem', 'zlat', 'srebr', 'antique', 'pearl', 'khaki', 'tamn',
];

function foldTekst(t: string): string {
  return t
    .toLowerCase()
    .replace(/č|ć/g, 'c')
    .replace(/š/g, 's')
    .replace(/ž/g, 'z')
    .replace(/đ/g, 'd');
}

export type CallPhase = 'starting' | 'greeting' | 'listening' | 'thinking' | 'speaking' | 'ended' | 'error';

export interface CallSnapshot {
  id: string;
  callerNumber: string | null;
  callerName: string | null;
  phase: CallPhase;
  mode: 'gemini' | 'echo';
  startedAt: string;
  durationMs: number;
  turns: number;
  toolCalls: number;
  transferRequested: boolean;
  geminiState: string | null;
  error: string | null;
  metrics: {
    rtpIn: number;
    rtpOut: number;
    inboundLevel: number;
    lastAudioFromUserMs: number | null;
    lastAudioToUserMs: number | null;

    audioPath: 'waiting' | 'ok';
  };
}

export interface CallSessionOptions {
  id: string;
  channel: AriChannel;
  ari: AriClient;
  cfg: GatewayConfig;
  settings: AssistantSettings;
  store: Store;
  rtpPort: number;
}

export class CallSession extends EventEmitter {
  readonly id: string;
  readonly channel: AriChannel;
  private ari: AriClient;
  private cfg: GatewayConfig;
  private settings: AssistantSettings;
  private store: Store;
  private rtpPort: number;

  private rtp?: RtpEndpoint;
  private bridgeId?: string;
  private mediaChannelId?: string;
  private gemini?: GeminiLiveSession;

  private inResampler: PcmResampler;
  private outResampler: PcmResampler;

  private outQueue: Buffer = Buffer.alloc(0);
  private paceTimer?: NodeJS.Timeout;
  private silenceFrame: Buffer;
  private lastInboundAt = 0;
  private lastOutboundAt = 0;
  private flushIdleTicks = 0;

  private startedAt = new Date();
  private phase: CallPhase = 'starting';
  private turns = 0;
  private toolCallCount = 0;

  private appliedRuleIds = new Set<number>();

  private lastUserSpeechEndAt = 0;

  private rtpInLogged = 0;

  private recordOut?: ReturnType<typeof createWriteStream>;
  private recordPath?: string;
  private recordedBytes = 0;
  private recordIn?: ReturnType<typeof createWriteStream>;
  private recordInPath?: string;
  private recordedInBytes = 0;
  private outBuffer: Buffer[] = [];
  private outBufferedBytes = 0;
  private inBuffer: Buffer[] = [];
  private inBufferedBytes = 0;
  private lastToolQuery: string | null = null;
  private tokensIn = 0;
  private tokensOut = 0;
  private narudzbaZapisana = false;

  private paceTicks = 0;
  private paceLateTicks = 0;
  private paceMaxLateMs = 0;

  private paceMaxQueueSec = 0;

  private echoTicks = 0;

  private bargeInStart = 0;

  private toolsThisTurn = 0;

  private izmisljanja = 0;

  private reconnects = 0;
  private reconnectInFlight = false;
  private pozdravljeno = false;

  private lastUserText = '';

  private outLevelDb = -60;

  private suppressOutUntil = 0;

  private prekida = 0;

  private brendovi = new Set<string>();
  private brendoviSkupljeni = false;

  private dozvoljeniNazivi = new Set<string>();
  private bojeURezultatu = new Set<string>();
  private transferRequested = false;
  private errorMessage: string | null = null;
  private ended = false;

  private liveInTranscript = '';

  private userAudio: Buffer[] = [];
  private userAudioBytes = 0;
  private sttInFlight = false;
  private liveOutTranscript = '';
  private transcriptTimer?: NodeJS.Timeout;

  constructor(opts: CallSessionOptions) {
    super();
    this.id = opts.id;
    this.channel = opts.channel;
    this.ari = opts.ari;
    this.cfg = opts.cfg;
    this.settings = opts.settings;
    this.store = opts.store;
    this.rtpPort = opts.rtpPort;

    this.inResampler = new PcmResampler(opts.cfg.audio.sipRate, opts.cfg.audio.geminiInRate);
    this.outResampler = new PcmResampler(opts.cfg.audio.geminiOutRate, opts.cfg.audio.sipRate);

    this.silenceFrame = Buffer.alloc(
      Math.round((opts.cfg.audio.sipRate * opts.cfg.audio.chunkMs) / 1000),
      0xff,
    );
  }

  get mode(): 'gemini' | 'echo' {
    return this.cfg.echoMode || !this.cfg.gemini.apiKey ? 'echo' : 'gemini';
  }

  snapshot(): CallSnapshot {
    return {
      id: this.id,
      callerNumber: this.channel.caller?.number ?? null,
      callerName: this.channel.caller?.name ?? null,
      phase: this.phase,
      mode: this.mode,
      startedAt: this.startedAt.toISOString(),
      durationMs: Date.now() - this.startedAt.getTime(),
      turns: this.turns,
      toolCalls: this.toolCallCount,
      transferRequested: this.transferRequested,
      geminiState: this.gemini?.state ?? null,
      error: this.errorMessage,
      metrics: {
        rtpIn: this.rtp?.stats.packetsIn ?? 0,
        rtpOut: this.rtp?.stats.packetsOut ?? 0,
        inboundLevel: 0,
        lastAudioFromUserMs: this.lastInboundAt ? Date.now() - this.lastInboundAt : null,
        lastAudioToUserMs: this.lastOutboundAt ? Date.now() - this.lastOutboundAt : null,
        audioPath: this.rtp?.remoteLearned ? 'ok' : 'waiting',
      },
    };
  }

  async start(): Promise<void> {
    this.startRecording();
    const callerNumber = this.channel.caller?.number ?? null;
    this.store.createCall({
      id: this.id,
      started_at: this.startedAt.toISOString(),
      ended_at: null,
      duration_ms: null,
      caller_number: callerNumber,
      caller_name: this.channel.caller?.name ?? null,
      status: 'active',
      mode: this.mode,
      channel_id: this.channel.id,
      bridge_id: null,
      tool_calls: 0,
      error: null,
    });
    this.emit('update', this.snapshot());

    this.rtp = new RtpEndpoint({
      port: this.rtpPort,
      sampleRate: this.cfg.audio.sipRate,
      frameMs: this.cfg.audio.chunkMs,
      codec: 'ulaw',
    });
    this.rtp.on('audio', (payload: Buffer) => this.onRtpAudio(payload));
    this.rtp.on('error', (err: Error) => this.fail(`RTP: ${err.message}`));
    await this.rtp.start();

    await this.ari.answer(this.channel.id);

    const bridge = await this.ari.createBridge('mixing');
    this.bridgeId = bridge.id;
    this.store.updateCall(this.id, { bridge_id: bridge.id });

    const media = await this.ari.createExternalMedia({
      externalHost: `${this.cfg.ari.externalHost}:${this.rtpPort}`,
      format: 'ulaw',
      direction: 'both',
    });
    this.mediaChannelId = media.id;

    await this.ari.addChannelToBridge(bridge.id, this.channel.id);
    await this.ari.addChannelToBridge(bridge.id, media.id);
    log.info(`Poziv ${this.id}: bridge ${bridge.id}, external media ${media.id} -> UDP ${this.rtpPort}`);

    if (this.mode === 'gemini') {
      await this.startGemini();
    } else {
      this.setPhase('listening');
      log.info(`Poziv ${this.id}: echo režim (bez Gemini ključa) — vraćam audio nazad.`);

      try {
        await this.ari.play(this.channel.id, 'sound:beep');
      } catch {

      }
    }

    const tickMs = this.cfg.audio.chunkMs;
    const frameBytes = Math.round((this.cfg.audio.sipRate * tickMs) / 1000);
    let nextTick = Date.now() + tickMs;

    const pump = (): void => {
      if (this.ended || !this.rtp) return;

      const lateness = Date.now() - nextTick;
      if (lateness > this.paceMaxLateMs) this.paceMaxLateMs = lateness;
      if (lateness > tickMs) this.paceLateTicks++;
      this.paceTicks++;

      let sent = 0;

      while (Date.now() >= nextTick && sent < 8) {
        let frame: Buffer;
        if (this.outQueue.length >= frameBytes) {
          frame = this.outQueue.subarray(0, frameBytes);
          this.outQueue = this.outQueue.subarray(frameBytes);
          this.flushIdleTicks = 0;
        } else if (this.outQueue.length > 0) {
          frame = Buffer.concat([this.outQueue, Buffer.alloc(frameBytes - this.outQueue.length)]);
          this.outQueue = Buffer.alloc(0);
        } else {
          frame = this.silenceFrame;
          this.flushIdleTicks++;
          if (this.flushIdleTicks > 1 && this.phase === 'speaking') this.setPhase('listening');
        }
        this.rtp.send(frame);
        this.lastOutboundAt = Date.now();

        this.outLevelDb = this.outLevelDb * 0.8 + rmsDbfs(ulawBufferToPcm(frame)) * 0.2;
        nextTick += tickMs;
        sent++;
      }

      if (nextTick < Date.now() - tickMs * 10) nextTick = Date.now() + tickMs;

      this.paceTimer = setTimeout(pump, Math.max(0, nextTick - Date.now()));
    };
    this.paceTimer = setTimeout(pump, tickMs);

    this.emit('update', this.snapshot());
  }

  private async startGemini(): Promise<void> {
    const settings = this.settings;
    this.gemini = await GeminiLiveSession.connect({
      apiKey: this.cfg.gemini.apiKey,
      model: settings.model || this.cfg.gemini.model,
      voice: settings.voice || this.cfg.gemini.voice,
      languageCode: this.cfg.gemini.languageCode || undefined,
      temperature: this.cfg.gemini.temperature,
      systemPrompt: this.buildSystemPrompt(),
      inputTranscription: this.cfg.gemini.inputTranscription,
      outputTranscription: this.cfg.gemini.outputTranscription,
      vadSilenceMs: this.cfg.gemini.vadSilenceMs,
      vadPrefixMs: this.cfg.gemini.vadPrefixMs,
      thinkingBudget: this.cfg.gemini.thinkingBudget,
      tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
      outputSampleRate: this.cfg.audio.geminiOutRate,
      callbacks: {
        onAudio: (pcm) => this.onGeminiAudio(pcm),
        onInterrupted: () => this.handleInterruption(),
        onInputTranscript: (text, finished) => this.onTranscript('user', text, finished),
        onOutputTranscript: (text, finished) => this.onTranscript('assistant', text, finished),
        onUsage: (meta) => {
          const ulaz = Number(meta.promptTokenCount ?? 0);
          const izlaz = Number(meta.responseTokenCount ?? meta.candidatesTokenCount ?? 0);
          if (ulaz > 0 || izlaz > 0) {
            this.tokensIn += ulaz;
            this.tokensOut += izlaz;
            this.store.addUsage(this.id, ulaz, izlaz);
          }
        },
        onTurnComplete: () => {
          this.turns = this.gemini?.turns ?? this.turns;
          this.provjeriIzmisljanje();
          this.flushTranscript();
          this.fixTranscriptAsync();
          this.emit('update', this.snapshot());
          this.toolsThisTurn = 0;
        },
        onToolCall: (calls) => void this.handleToolCalls(calls),
        onError: (err) => this.fail(`Gemini: ${err.message}`),
        onClose: (reason) => {
          if (this.ended) return;
          if (reason !== 'normal') log.warn(`Poziv ${this.id}: Gemini sesija zatvorena (${reason}).`);

          void this.ponovnoSpajanje(reason);
        },
      },
    });

    if (this.pozdravljeno) return;
    this.pozdravljeno = true;
    this.setPhase('greeting');

    this.gemini.sendText(
      `[SISTEM] Pozivaoc je upravo uspostavio telefonski poziv sa Giga.ba. ` +
        `Započni razgovor pozdravom: "${this.settings.openingMessage}" i kratko pitaj kako možeš pomoći. ` +
        `Ne dodavaj ništa drugo u prvoj rečenici.`,
    );
  }

  private async ponovnoSpajanje(razlog: string): Promise<void> {
    if (this.ended || this.reconnectInFlight) return;
    if (this.reconnects >= 3) {
      log.error(`Poziv ${this.id}: Gemini se ne vraća (${razlog}) — poziv se završava.`);
      this.setPhase('ended');
      await this.hangup('gemini_nedostupan').catch(() => {});
      return;
    }
    this.reconnectInFlight = true;
    this.reconnects++;
    log.warn(`Poziv ${this.id}: ponovno spajam Gemini (${this.reconnects}. pokušaj, razlog: ${razlog}).`);
    await new Promise((r) => setTimeout(r, 250));
    try {
      await this.startGemini();
      this.gemini?.sendText(
        '[SISTEM] Veza je na trenutak prekinuta i sada je ponovo uspostavljena. ' +
          'Nastavi razgovor tamo gdje smo stali — kratko se izvini ("Izvinjavam se, tu sam") i nastavi.',
      );
      log.info(`Poziv ${this.id}: Gemini ponovo spojen.`);
    } catch (err) {
      log.error(`Poziv ${this.id}: ponovno spajanje nije uspjelo (${(err as Error).message}).`);
      this.reconnectInFlight = false;

      setTimeout(() => void this.ponovnoSpajanje('pokušaj 2'), 800);
      return;
    }
    this.reconnectInFlight = false;
  }

  private provjeriIzmisljanje(): void {
    if (this.ended || !this.gemini) return;
    const tekst = this.liveOutTranscript.trim();
    if (!tekst) return;
    const pominjeCijenu = /\b\d{2,5}\s*(km|maraka|marke)\b/i.test(tekst) || /\bmaraka\b/i.test(tekst);
    const pominjeArtikal =
      /(stol|stolic|ormar|komod|krevet|polica|tepih|jelka|trosjed|sofa|fotelj|madrac)/i.test(tekst);

    if (!this.brendoviSkupljeni) {
      try {
        this.brendovi = new Set(this.store.brands().map((b) => b.toUpperCase()));
      } catch {
        this.brendovi = new Set();
      }
      this.brendoviSkupljeni = true;
    }
    const rijeciOdgovora = (tekst.toUpperCase().match(/[A-ZČĆŽŠĐ]{4,}/g) ?? []).map((w) =>
      w.replace(/[ČĆŽŠĐ]/g, (c) => ({ Č: 'C', Ć: 'C', Ž: 'Z', Š: 'S', Đ: 'D' })[c] ?? c),
    );
    const pominjeBrend = rijeciOdgovora.some((w) => this.brendovi.has(w));

    if (this.toolsThisTurn > 0 && this.dozvoljeniNazivi.size > 0) {
      const izmisljenaKategorija =
        /(medicinsk|pomagal|oprema za|lijekov|farmaceut|industrijsk|poljoprivred|građevinsk|gradjevinsk)/i.test(
          foldTekst(tekst),
        );
      const imaTogPojma = [...this.dozvoljeniNazivi].some((n) =>
        /(medicinsk|pomagal|oprem|lijek|industrij|poljoprivred|gradjevinsk)/i.test(foldTekst(n)),
      );
      if (izmisljenaKategorija && !imaTogPojma) {
        log.warn(`Poziv ${this.id}: model izmišlja kategoriju — ispravljam.`);
        this.gemini.sendContext(
          '[SISTEM] GREŠKA: izmislila si kategoriju („medicinska pomagala" i sl.). To je zabranjeno. ' +
            'Reci kupcu najbliži NAZIV iz rezultata i pitaj: „Mislite li na …?" Ako nijedan nije blizu, ' +
            'reci „Tog naziva nemamo u ponudi". Dostupni nazivi: ' +
            [...this.dozvoljeniNazivi].slice(0, 6).join(' | '),
        );
        return;
      }

      if (/nemamo/i.test(foldTekst(tekst))) {
        log.warn(`Poziv ${this.id}: model kaže „nemamo" a alat je vratio artikle — ispravljam.`);
        this.gemini.sendContext(
          '[SISTEM] GREŠKA: rekla si „nemamo", a alat je vratio artikle. NIKADA ne reci „nemamo" ako ' +
            'lista nije prazna. Reci šta imamo: ' +
            [...this.dozvoljeniNazivi].slice(0, 5).join(' | '),
        );
        return;
      }
    }

    if (this.toolsThisTurn > 0 && this.bojeURezultatu.size > 0) {
      const izgovorene = BOJE_RIJECI.filter((b) => foldTekst(tekst).includes(b));
      const izmisljene = izgovorene.filter((b) => !this.bojeURezultatu.has(b));
      if (izmisljene.length > 0) {
        log.warn(
          `Poziv ${this.id}: model pominje boju koje nema u rezultatu (${izmisljene.join(', ')}); dostupno: ${[...this.bojeURezultatu].join(', ')}.`,
        );
        this.gemini.sendContext(
          '[SISTEM] GREŠKA: pomenula si boju koje NEMA u rezultatu (' +
            izmisljene.join(', ') +
            '). Dostupne boje su SAMO: ' +
            [...this.bojeURezultatu].join(', ') +
            '. Ispravi se kratko i nabroji samo stvarne boje. Nikada ne izmišljaj boju.',
        );
        return;
      }
    }

    if (this.toolsThisTurn > 0 && this.dozvoljeniNazivi.size > 0) {
      const uRezultatu = [...this.dozvoljeniNazivi].join(' | ');
      const strani = rijeciOdgovora.filter(
        (w) => this.brendovi.has(w) && ![...this.dozvoljeniNazivi].some((n) => n.includes(w)),
      );
      if (strani.length > 0) {
        log.warn(
          `Poziv ${this.id}: model pominje „${strani[0]}" a alat je vratio drugo — ispravljam.`,
        );
        this.gemini.sendContext(
          '[SISTEM] GREŠKA: pomenula si naziv koji NIJE u rezultatu alata (' +
            strani.join(', ') +
            '). Alat je vratio TAČNO ovo: ' +
            uRezultatu +
            '. Ispravi se kratko kupcu i govori SAMO o navedenim artiklima.',
        );
        return;
      }
    }

    const tvrdiNarudzbu =
      /(zapisali smo narud|narudzb|narudžb|naruceno|naručeno|naručili ste|narucili ste|evidentirali smo)/i.test(
        tekst,
      );
    if (tvrdiNarudzbu && !this.narudzbaZapisana) {
      log.warn(`Poziv ${this.id}: model tvrdi da je narudžba zapisana, a nije — ispravljam.`);
      this.gemini.sendContext(
        '[SISTEM] GREŠKA: narudžba NIJE zapisana u bazi. Ne smiješ reći da je zapisana. ' +
          'Pozovi alat zapisi_narudzbu sa svim podacima koje imaš (ime, prezime, telefon, adresa, ' +
          'poštanski broj ili grad, artikli). Ako alat vrati ok:false — pitaj SAMO podatak iz polja ' +
          'sljedece_pitanje i ponovo pozovi alat. Tek kad alat vrati ok:true smiješ reći da je zapisana.',
      );
      return;
    }

    if (this.toolsThisTurn === 0 && (pominjeCijenu || pominjeArtikal || pominjeBrend)) {
      this.izmisljanja++;
      log.warn(
        `Poziv ${this.id}: model je govorio o artiklima BEZ poziva alata (${this.izmisljanja}. put) — šaljem ispravku.`,
      );
      this.gemini.sendContext(
        '[SISTEM] GREŠKA: upravo si navela naziv/cenu/dimenziju bez provjere u bazi. ' +
          'To je zabranjeno. Odmah se kratko izvini kupcu ("Izvinjavam se, provjeriću tačno") i pozovi alat ' +
          'pretraži_proizvode sa onim što kupac traži. Ako alat ne vrati artikal — reci da ga nemamo u ponudi. ' +
          'Nikada ne izmišljaj nazive proizvoda ni cijene.',
      );
    }
  }

  private buildSystemPrompt(): string {
    const base = this.settings.systemPrompt;
    const rules = buildRulesBlock(this.store.listRules(true));
    const extra = [
      rules,
      '',
      'KONTEKST OVOG POZIVA',
      `- Kompanija: ${this.settings.companyName}.`,
      `- Današnji datum: ${new Date().toLocaleDateString('bs-BA')}.`,
      '- Razgovor je telefonski: kratki odgovori, bez nabrajanja i bez ponavljanja cijena više puta.',
      '- Ako te kupac prekine dok govoriš, odmah stani i saslušaj.',
      '- Ako alat vrati "pronadeno: 0", reci da nemaš potvrđenu informaciju u ponudi i ponudi zaposlenika.',
      '- Cijene uvijek izgovaraj onako kako ih alat vrati (u KM).',
      '- CIJENE I BROJEVE IZGOVARAJ RIJEČIMA. Ako alat vrati polje "cijena_izgovor", izgovori TAČNO to ' +
        '(npr. "osamdeset pet maraka"), nikada kao cifre ("85 KM").',
      '- Dimenzije izgovaraj riječima, npr. "sto pedeset tri puta četrdeset".',
      '- Kada čitaš listu proizvoda: kratko, po jedan proizvod, bez zagrada, bez šifri i bez linkova.',

      '- Kada moraš provjeriti podatke (poziv alata), reci kratko da provjeravaš — ali NIKADA ne izgovaraj ' +
        'riječ "sekund". Mijenjaj izraz: "Momenat.", "Samo trenutak.", "Da provjerim.", "Samo da vidim." ' +
        'Nikada ne ponavljaj istu frazu dva puta u istom razgovoru.',

      '- BOJE: reci SAMO boju koja piše u polju "boje" tog proizvoda. Ako polja nema, reci da boja nije navedena. ' +
        'Nikada ne izmišljaj boju i ne prenosи boje drugih artikala (stolica iz seta) na ovaj artikal.',
      '- Govori tempom normalnog razgovora, ne brže. Bolje malo sporije i jasnije nego brzo i nejasno.',

      '- NARUDŽBA ide STROGO po redu, jedan podatak po jedan: ime, prezime, telefon, ADRESA (ulica i broj), ' +
        'POŠTANSKI BROJ. Ako kupac ne zna poštanski broj, traži NAZIV GRADA. Nikad ne traži dva podatka u istoj rečenici.',
      '- POPUST NA KOLIČINU (isti artikal, ista boja, iste dimenzije): 2-4 komada 5%, 5-9 komada 7%, ' +
        '10 i više 10%. Veći popust ne postoji — ne obećavaj ga. Iznos i uštedu uzmi iz alata za narudžbu.',

      '- NIKADA ne računaj u glavi. Kad kupac pita "koliko ukupno", "ukupna cijena", "koliko košta sve" ' +
        'ili "sa popustom", OBAVEZNO pozovi alat izracunaj_ukupno i prenesi NJEGOVE brojeve (ukupno_km, popust_ukupno_km). ' +
        'Nikad ne sabiraj sam, ni ne oduzimaj popust po svojoj procjeni.',
      '- DOSTAVA (privremeno): uvijek reci da je dostava MINIMALNO deset maraka i da se obračunava po težini pošiljke, ' +
        'te da je za tačan iznos najbolje pitati operatera. Nikad ne reci da je dostava besplatna ' +
        'i ne dodaj dostavu u ukupan iznos svojom procjenom.',
      '- ZA SVAKI PROIZVOD UVIJEK NAVEDI DOSTUPNOST: "dostupno" ili "trenutno nema na stanju". ' +
        'Ako alat vrati polja "dostupnih_varijanti"/"nedostupne_varijante", reci koje boje/dimenzije ima, a koje nema.',
      '- Kada kupac pita detalje proizvoda, navedi: dimenzije, boju, materijal i dostupnost — ono što alat vrati. ' +
        'Ako neko polje kaže "nije navedeno", ne izmišljaj ga.',
      '- Ako alat vrati više varijanti (boja, dimenzija), pitaj kupca KOJU varijantu želi i provjeri je li ta dostupna.',
      '- DOSTUPNOST: čitaj isključivo kako piše u podacima ("da" ili "trenutno nije dostupno"). ' +
        'Ako nije dostupno, reci "trenutno nemamo na stanju" i NE nudi taj proizvod kao opciju. ' +
        'Ako proizvoda nema u ponudi, reci "to nemamo u ponudi" — bez izmišljanja cijene ili modela.',
    ].join('\n');
    return `${base}\n${extra}`;
  }

  private onRtpAudio(payload: Buffer): void {
    if (this.ended) return;
    this.lastInboundAt = Date.now();
    if (this.rtpInLogged++ === 0) {
      log.info(`Poziv ${this.id}: prvi audio paket stigao iz telefonije (${payload.length} B).`);
    }

    if (this.recordIn) {
      this.inBuffer.push(Buffer.from(payload));
      this.inBufferedBytes += payload.length;
      this.recordedInBytes += payload.length;
      if (this.inBufferedBytes >= 16000) {
        this.recordIn.write(Buffer.concat(this.inBuffer));
        this.inBuffer = [];
        this.inBufferedBytes = 0;
      }
    }

    const pcm8k = ulawBufferToPcm(payload);
    const level = rmsDbfs(pcm8k);
    if (level > -70) this.emit('inboundLevel', level);

    this.provjeriPrekid(level);

    if (this.mode === 'echo') {
      this.outQueue = Buffer.concat([this.outQueue, payload]);
      this.trimQueue();
      return;
    }
    if (!this.gemini) return;

    if (this.cfg.audio.halfDuplex && this.phase === 'speaking') return;

    const up = this.inResampler.process(pcm8k);
    if (up.length) {
      this.gemini.sendAudio(up);

      const asistenticaGovori = this.phase === 'speaking' || this.outQueue.length > 0;
      if (!asistenticaGovori && level > -55 && this.userAudioBytes < 16000 * 2 * 30) {
        this.userAudio.push(Buffer.from(up));
        this.userAudioBytes += up.length;
      }
    }
    if (level > -45 && this.phase === 'listening') {

      this.emit('userSpeaking', level);
    }

    if (this.phase === 'speaking' && level > -30) this.echoTicks++;
  }

  private provjeriPrekid(level: number): void {
    if (!this.cfg.audio.bargeIn) return;
    const govoriAsistentica = this.outQueue.length > 0 || this.phase === 'speaking';
    if (!govoriAsistentica) {
      this.bargeInStart = 0;
      return;
    }

    if (level <= this.cfg.audio.bargeInDb) {
      this.bargeInStart = 0;
      return;
    }

    if (this.outLevelDb > -45 && level < this.outLevelDb - 6) {
      this.bargeInStart = 0;
      return;
    }
    const sad = Date.now();
    if (this.bargeInStart === 0) {
      this.bargeInStart = sad;
      return;
    }
    if (sad - this.bargeInStart < this.cfg.audio.bargeInMs) return;

    this.bargeInStart = 0;
    this.prekida++;
    const bilo = this.outQueue.length;
    this.ugasiMekano(25);
    this.suppressOutUntil = sad + 400;
    this.flushTranscript();
    this.setPhase('listening');
    log.info(`Poziv ${this.id}: kupac prekinuo — obrisano ${bilo} B odlaznog audija (${this.prekida}. prekid).`);
    this.emit('interrupted');

    this.gemini?.interrupt?.();
  }

  private onGeminiAudio(pcm: Buffer): void {
    if (this.ended) return;

    if (this.suppressOutUntil > Date.now()) return;

    if (this.lastUserSpeechEndAt > 0) {
      const ms = Date.now() - this.lastUserSpeechEndAt;
      this.lastUserSpeechEndAt = 0;
      log.info(`Poziv ${this.id}: odgovor za ${ms} ms (od kraja rečenice do prvog glasa).`);
    }
    if (this.phase !== 'speaking') this.setPhase('speaking');
    const down = this.outResampler.process(pcm);
    if (down.length) {
      const ulaw = pcmBufferToUlaw(down);
      this.outQueue = Buffer.concat([this.outQueue, ulaw]);
      const secs = this.outQueue.length / this.cfg.audio.sipRate;
      if (secs > this.paceMaxQueueSec) this.paceMaxQueueSec = secs;
      if (this.recordOut) {
        this.outBuffer.push(Buffer.from(ulaw));
        this.outBufferedBytes += ulaw.length;
        this.recordedBytes += ulaw.length;
        if (this.outBufferedBytes >= 16000) {
          this.recordOut.write(Buffer.concat(this.outBuffer));
          this.outBuffer = [];
          this.outBufferedBytes = 0;
        }
      }
      this.trimQueue();
    }
    this.lastOutboundAt = Date.now();
  }

  private startRecording(): void {
    if (!this.cfg.audio.recordCalls) return;
    try {
      const dir = this.cfg.audio.recordDir;
      mkdirSync(dir, { recursive: true });
      const pathOut = join(dir, `${this.id}-out.wav`);
      const streamOut = createWriteStream(pathOut);
      streamOut.write(Buffer.alloc(44));
      this.recordPath = pathOut;
      this.recordOut = streamOut;
      this.recordedBytes = 0;

      const pathIn = join(dir, `${this.id}-in.wav`);
      const streamIn = createWriteStream(pathIn);
      streamIn.write(Buffer.alloc(44));
      this.recordInPath = pathIn;
      this.recordIn = streamIn;
      this.recordedInBytes = 0;

      log.info(`Poziv ${this.id}: snimam poziv -> ${pathOut} + ${pathIn}`);
    } catch (e) {
      log.warn(`Snimanje nije pocelo: ${(e as Error).message}`);
    }
  }

  private finishRecording(): void {
    if (this.recordOut && this.outBufferedBytes > 0 && this.outBuffer.length > 0) {
      this.recordOut.write(Buffer.concat(this.outBuffer));
      this.outBuffer = [];
      this.outBufferedBytes = 0;
    }
    const streamIn = this.recordIn;
    if (streamIn) {
      if (this.inBufferedBytes > 0 && this.inBuffer.length > 0) {
        streamIn.write(Buffer.concat(this.inBuffer));
        this.inBuffer = [];
        this.inBufferedBytes = 0;
      }
      this.recordIn = undefined;
      const totalIn = this.recordedInBytes;
      const putanjaIn = this.recordInPath as string;
      streamIn.end(() => {
        try {
          const header = ulawWavHeader(totalIn, this.cfg.audio.sipRate);
          const fd = openSync(putanjaIn, 'r+');
          writeSync(fd, header, 0, header.length, 0);
          closeSync(fd);
        } catch {}
      });
    }
    const stream = this.recordOut;
    if (!stream) return;
    this.recordOut = undefined;
    const total = this.recordedBytes;
    stream.end(() => {
      try {
        const header = ulawWavHeader(total, this.cfg.audio.sipRate);
        const fd = openSync(this.recordPath as string, 'r+');
        writeSync(fd, header, 0, header.length, 0);
        closeSync(fd);
        log.info(`Poziv ${this.id}: snimka gotova (${(total / this.cfg.audio.sipRate).toFixed(1)} s) -> ${this.recordPath}`);
      } catch {

      }
    });
  }

  private trimQueue(): void {
    const frameBytes = Math.round((this.cfg.audio.sipRate * this.cfg.audio.chunkMs) / 1000);
    const maxBytes = (this.cfg.audio.sipRate * 25) | 0;
    if (this.outQueue.length > maxBytes) {
      const excess = this.outQueue.length - maxBytes;
      const cut = Math.ceil(excess / frameBytes) * frameBytes;
      this.outQueue = this.outQueue.subarray(cut);
      log.warn(`Poziv ${this.id}: odbačeno ${cut} B (red > 25 s — telefon ne prima audio).`);
    }
  }

  private ugasiMekano(zadrziMs = 20): void {
    const zadrzi = Math.round((this.cfg.audio.sipRate * zadrziMs) / 1000);
    const n = Math.min(zadrzi, this.outQueue.length);
    const rep = n > 0 ? Buffer.from(this.outQueue.subarray(this.outQueue.length - n)) : Buffer.alloc(0);
    this.outQueue = Buffer.alloc(0);
    if (n <= 0) return;
    try {
      const pcm = ulawBufferToPcm(rep);
      const uzoraka = pcm.length / 2;
      for (let i = 0; i < uzoraka; i++) {
        const g = 1 - i / uzoraka;
        pcm.writeInt16LE(Math.round(pcm.readInt16LE(i * 2) * g), i * 2);
      }
      this.outQueue = pcmBufferToUlaw(pcm);
    } catch {

    }
  }

  private handleInterruption(): void {
    if (this.outQueue.length > 0) log.info(`Poziv ${this.id}: prekid — gasim ${this.outQueue.length} B odlaznog audija.`);
    this.ugasiMekano(25);
    this.flushTranscript();
    this.setPhase('listening');
    this.emit('interrupted');
  }

  private async handleToolCalls(calls: GeminiToolCall[]): Promise<void> {
    if (!this.gemini) return;
    const responses: Array<{ id: string; name: string; response: Record<string, unknown> }> = [];

    for (const call of calls) {
      let response: Record<string, unknown>;
      try {
        response = await executeTool(call.name, call.args, {
          store: this.store,
          callId: this.id,
          lastUserText: this.lastUserText,
          onTransferRequested: (reason) => {
            this.transferRequested = true;
            this.emit('transfer', reason);
          },
          countToolCall: () => {
            this.toolCallCount++;
            this.store.updateCall(this.id, { tool_calls: this.toolCallCount });
          },
        });
      } catch (err) {
        response = { greska: `Alat nije uspio: ${(err as Error).message}` };
        log.error(`Alat ${call.name}: ${(err as Error).message}`);
      }
      if (call.name === 'pretrazi_proizvode') {
        const q = String((call.args as Record<string, unknown>)?.upit ?? '').trim();
        if (q) this.lastToolQuery = q;
      }
      this.store.addMessage(this.id, 'tool', JSON.stringify(response).slice(0, 4000), call.name);
      responses.push({ id: call.id, name: call.name, response });
      this.emit('tool', { name: call.name, args: call.args });
    }

    const kratkaNajava = this.cfg.audio.sipRate * 6;
    if (this.outQueue.length > kratkaNajava) {
      log.info(`Poziv ${this.id}: gasim ${this.outQueue.length} B zastarjelog audija prije odgovora alata.`);
      this.ugasiMekano(30);
      this.suppressOutUntil = Date.now() + 120;
    }
    for (const r of responses) {
      if (r.name === 'zapisi_narudzbu') {
        this.narudzbaZapisana = r.response?.ok === true;
        if (this.narudzbaZapisana) {
          log.info(`Poziv ${this.id}: narudžba zapisana (id ${String(r.response?.narudzba ?? '?')}).`);
        }
      }
    }

    this.toolsThisTurn += responses.length;

    this.dozvoljeniNazivi.clear();
    this.bojeURezultatu.clear();
    for (const r of responses) {
      const json = JSON.stringify(r.response);
      for (const m of json.matchAll(/"(?:naziv|title)"\s*:\s*"([^"]{4,120})"/g)) {
        this.dozvoljeniNazivi.add(m[1]!.toUpperCase());
        for (const boja of BOJE_RIJECI) {
          if (foldTekst(m[1]!).includes(boja)) this.bojeURezultatu.add(boja);
        }
      }
      const spisak = json.match(/"boje_dostupne"\s*:\s*\[([^\]]*)\]/);
      if (spisak && spisak[1]) {
        for (const b of spisak[1].split(',')) {
          const cist = foldTekst(b.replace(/["\s]/g, ''));
          if (cist) this.bojeURezultatu.add(cist);
        }
      }
    }
    this.gemini.sendToolResponse(responses);
    this.emit('update', this.snapshot());
  }

  private jeNerazumljivo(tekst: string): boolean {
    const t = String(tekst ?? '').trim();
    if (t.length < 3) return false;
    const strano = (t.match(/[^\u0000-\u024F\s\d.,!?%-]/g) ?? []).length;
    return strano > Math.max(1, t.length * 0.2);
  }

  private onTranscript(role: 'user' | 'assistant', text: string, finished: boolean): void {
    if (role === 'user') {
      this.liveInTranscript += text;
      this.lastUserText = this.liveInTranscript.trim();
    } else this.liveOutTranscript += text;

    if (role === 'user' && finished) this.lastUserSpeechEndAt = Date.now();

    if (role === 'user' && finished && this.gemini && this.jeNerazumljivo(this.liveInTranscript)) {
      log.warn(`Poziv ${this.id}: nerazumljiv transkript kupca — tražim ponavljanje.`);
      this.gemini.sendContext(
        'Kupčev govor je bio nerazumljiv (loša veza). NE odgovaraj na sadržaj i NE nabrajaj proizvode. ' +
          'Reci samo: „Izvinite, nisam Vas najbolje čula — možete li ponoviti?" i sačekaj.',
      );
      this.liveInTranscript = '';
      return;
    }

    if (role === 'user' && finished && this.gemini) {
      try {
        for (const rule of this.store.matchRules(this.liveInTranscript)) {
          if (this.appliedRuleIds.has(rule.id)) continue;
          this.appliedRuleIds.add(rule.id);
          this.gemini.sendContext(buildRuleReminder(rule));
          log.info(`Poziv ${this.id}: aktivirano pravilo "${rule.title}".`);
        }
      } catch (err) {
        log.warn(`Pravila nije moguće primijeniti: ${(err as Error).message}`);
      }
    }

    this.emit('transcript', {
      callId: this.id,
      role,
      text: role === 'user' ? this.liveInTranscript : this.liveOutTranscript,
      finished,
    });

    if (finished) this.flushTranscript();
    else if (!this.transcriptTimer) {
      this.transcriptTimer = setTimeout(() => this.flushTranscript(), 2500);
    }
    if (role === 'user' && this.phase === 'speaking' && !this.outQueue.length) this.setPhase('listening');
  }

  private fixTranscriptAsync(): void {
    if (this.sttInFlight || !this.userAudio.length) return;
    const pcm = Buffer.concat(this.userAudio);
    this.userAudio = [];
    this.userAudioBytes = 0;
    if (pcm.length < 16000) return;

    let namjena: 'ime' | undefined;
    try {
      const radna = this.store.getOrderDraft(this.id);
      const bezImena = !radna.ime || !radna.prezime;
      const kratko = pcm.length / 2 / 16000 < 3;
      if (bezImena && kratko) namjena = 'ime';
    } catch {

    }

    this.sttInFlight = true;
    void transcribeBolje(pcm, 16000, () =>
      transcribeAccurate(this.cfg.gemini.apiKey, this.cfg.gemini.textModel, pcm, 16000, 12000, namjena),
    )
      .then(async (text) => {
        if (!text) return;
        if (this.store.replaceLastUserMessage(this.id, text)) {
          this.emit('transcript', { callId: this.id, role: 'user', text, finished: true });
          log.info(`Poziv ${this.id}: transkript kupca ispravljen -> "${text.slice(0, 70)}"`);
        }
        await this.prekontrolisiPretragu(text);
      })
      .catch(() => {})
      .finally(() => {
        this.sttInFlight = false;
      });
  }

  private async prekontrolisiPretragu(ispravljenTekst: string): Promise<void> {
    if (!this.gemini || this.ended) return;
    const recenica = ispravljenTekst.trim();
    if (recenica.length < 3) return;
    const prethodni = this.lastToolQuery;
    const rijeci = recenica
      .toLowerCase()
      .replace(/[^a-zčćžšđ0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    if (rijeci.length === 0) return;
    if (prethodni && rijeci.some((w) => prethodni.toLowerCase().includes(w.slice(0, 4)))) return;

    try {
      const res = await executeTool(
        'pretrazi_proizvode',
        { upit: recenica, limit: 5 },
        {
          store: this.store,
          callId: this.id,
          lastUserText: recenica,
          onTransferRequested: () => {},
          countToolCall: () => {},
        },
      );
      const proizvodi = Array.isArray(res.proizvodi)
        ? (res.proizvodi as Array<{ naziv?: string; cijena?: string }>)
        : [];
      if (proizvodi.length === 0) return;
      const lista = proizvodi
        .slice(0, 4)
        .map((p) => `${p.naziv} (${p.cijena})`)
        .join(' | ');
      log.info(`Poziv ${this.id}: kupac je rekao "${recenica.slice(0, 50)}" — ponovna pretraga: ${proizvodi.length}`);
      this.gemini.sendContext(
        '[SISTEM] ISPRAVKA RAZUMIJEVANJA: kupac je rekao: "' +
          recenica +
          '". Ti si prije toga tražila "' +
          (prethodni ?? '(ništa)') +
          '". To je bila greška. Evo tačnih rezultata: ' +
          lista +
          '. Kratko se ispravi kupcu i govori o ovim artiklima.',
      );
    } catch {
      /* ignore */
    }
  }

  private flushTranscript(): void {
    if (this.transcriptTimer) {
      clearTimeout(this.transcriptTimer);
      this.transcriptTimer = undefined;
    }
    if (this.liveInTranscript.trim()) {
      this.store.appendMessage(this.id, 'user', this.liveInTranscript);
      this.liveInTranscript = '';
    }
    if (this.liveOutTranscript.trim()) {
      this.store.appendMessage(this.id, 'assistant', this.liveOutTranscript);
      this.liveOutTranscript = '';
    }
  }

  private setPhase(phase: CallPhase): void {
    if (this.phase === phase) return;
    this.phase = phase;
    this.emit('update', this.snapshot());
  }

  private fail(message: string): void {
    this.errorMessage = message;
    log.error(`Poziv ${this.id}: ${message}`);
    this.setPhase('error');
  }

  async hangup(): Promise<void> {
    try {
      if (this.channel?.id) await this.ari.hangup(this.channel.id, 'normal');
    } catch (err) {
      log.debug(`hangup: ${(err as Error).message}`);
    }
  }

  async stop(reason = 'normal'): Promise<void> {
    if (this.ended) return;
    this.ended = true;
    this.finishRecording();
    this.setPhase('ended');
    if (this.paceTimer) clearInterval(this.paceTimer);
    this.flushTranscript();
    this.gemini?.close();
    this.rtp?.close();

    const endedAt = new Date();
    const durationMs = endedAt.getTime() - this.startedAt.getTime();

    if (this.echoTicks > 25) {
      log.warn(
        `Poziv ${this.id}: ${this.echoTicks} frame-ova eha dok je AI govorila ` +
          `(~${Math.round((this.echoTicks * this.cfg.audio.chunkMs) / 1000)} s). ` +
          'Ako se glas prekida, postavi AUDIO_HALF_DUPLEX=1 ili koristi slušalice.',
      );
    }

    if (this.mediaChannelId) {
      try {
        await this.ari.hangup(this.mediaChannelId, 'normal');
      } catch (err) {
        log.debug(`zatvaranje media kanala: ${(err as Error).message}`);
      }
    }
    if (this.bridgeId) {
      try {
        await this.ari.deleteBridge(this.bridgeId);
      } catch (err) {
        log.debug(`brisanje bridge-a: ${(err as Error).message}`);
      }
    }

    this.store.updateCall(this.id, {
      ended_at: endedAt.toISOString(),
      duration_ms: durationMs,
      status: this.errorMessage ? 'error' : 'completed',
      error: this.errorMessage,
      tool_calls: this.toolCallCount,
    });

    const rIn = this.rtp?.stats.packetsIn ?? 0;
    const rOut = this.rtp?.stats.packetsOut ?? 0;
    const latePct = this.paceTicks ? Math.round((this.paceLateTicks / this.paceTicks) * 100) : 0;
    log.info(
      `Poziv ${this.id}: tempiranje izlaza — ${this.paceTicks} tikova, kasnih ${this.paceLateTicks} (${latePct}%), ` +
        `najveće kašnjenje ${this.paceMaxLateMs} ms, najveći red ${this.paceMaxQueueSec.toFixed(1)} s.`,
    );
    log.info(
      `Poziv ${this.id} završen: ${(durationMs / 1000).toFixed(1)} s, ${this.turns} izmjena, ${this.toolCallCount} alata, ` +
        `RTP ulaz ${rIn} paketa (${((rIn * this.cfg.audio.chunkMs) / 1000).toFixed(1)} s), izlaz ${rOut} paketa.`,
    );
    if (rIn === 0) {
      log.warn(
        `Poziv ${this.id}: NIJE STIGAO NIJEDAN audio paket iz telefonije. ` +
          'Mikrofon u browseru nije poslao zvuk (dozvola?) ili media put nije uspostavljen.',
      );
    }
    this.emit('ended', { reason, durationMs });
    this.removeAllListeners();
  }
}
