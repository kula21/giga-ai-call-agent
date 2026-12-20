/**
 * Jedan telefonski poziv = jedan CallSession.
 *
 * Tok:
 *  1. StasisStart -> answer -> bridge -> externalMedia (slin 8 kHz) -> RTP socket
 *  2. dolazni RTP 8k -> resample 16k -> Gemini Live
 *  3. Gemini 24k -> resample 8k -> paced queue (20 ms) -> RTP prema Asterisku
 *  4. interrupted -> prazni queue (prekidanje AI-ja)
 *  5. hangup -> zatvori sve, sačuvaj transkript
 *
 * Echo režim (bez Gemini ključa): 2 -> 3 bez modela (vrati isti audio).
 */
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
import { GeminiLiveSession, type GeminiToolCall } from '../gemini/live.ts';
import { executeTool, TOOL_DECLARATIONS } from '../gemini/tools.ts';
import { buildRuleReminder, buildRulesBlock } from '../gemini/rules.ts';
import type { Store } from '../store/db.ts';
import { logger } from '../util/logger.ts';

const log = logger('call');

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
    /** 'waiting' = još nema RTP-a od Asteriska, 'ok' = audio put uspostavljen */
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

  private inResampler: PcmResampler; // 8k -> 16k
  private outResampler: PcmResampler; // 24k -> 8k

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
  /** ID-evi pravila koja su već poslata modelu u ovom pozivu. */
  private appliedRuleIds = new Set<number>();
  /** Kada je kupac završio rečenicu — za mjerenje latencije odgovora. */
  private lastUserSpeechEndAt = 0;
  /** Brojač za jednokratni log prvog ulaznog paketa. */
  private rtpInLogged = 0;
  /** Snimanje odlaznog audija (kad je AUDIO_RECORD_CALLS=1). */
  private recordOut?: ReturnType<typeof createWriteStream>;
  private recordPath?: string;
  private recordedBytes = 0;
  /** Statistika tempiranja odlaznog audija. */
  private paceTicks = 0;
  private paceLateTicks = 0;
  private paceMaxLateMs = 0;
  /** Najveći red čekanja odlaznog audija (sekunde) — koliko je model bio ispred telefona. */
  private paceMaxQueueSec = 0;
  /** Broj frame-ova sa visokim nivoom dok AI govori (dijagnostika eha). */
  private echoTicks = 0;
  /** Kada je kupac počeo govoriti dok asistentica govori (0 = ne govori). */
  private bargeInStart = 0;
  /** Koliko je alata pozvano u ovom krugu razgovora (0 = model odgovara bez podataka). */
  private toolsThisTurn = 0;
  /** Koliko je puta uhvaćeno izmišljanje podataka u ovom pozivu. */
  private izmisljanja = 0;
  /** Koliko je puta Gemini sesija ponovo otvorena u ovom pozivu. */
  private reconnects = 0;
  private reconnectInFlight = false;
  private pozdravljeno = false;
  /** Zadnja rečenica kupca — alati je koriste da prepoznaju namjeru („koliko ukupno"). */
  private lastUserText = '';
  /** Nivo sopstvenog odlaznog govora (dBFS) — za razlikovanje eha od kupca. */
  private outLevelDb = -60;
  /** Do kada odbacujemo pristigli audio (rep prekinute rečenice). */
  private suppressOutUntil = 0;
  /** Koliko je puta kupac prekinuo asistenticu u ovom pozivu. */
  private prekida = 0;
  /** Brendovi iz kataloga — za provjeru da model ne pominje proizvod bez alata. */
  private brendovi = new Set<string>();
  private brendoviSkupljeni = false;
  /** Nazivi koje je alat vratio u ovom krugu — ništa drugo se ne smije izgovoriti. */
  private dozvoljeniNazivi = new Set<string>();
  private transferRequested = false;
  private errorMessage: string | null = null;
  private ended = false;

  private liveInTranscript = '';
  /** PCM16 16 kHz audio kupca od zadnjeg poteza — za TAČAN transkript. */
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
    // Tišina u G.711 µ-law je 0xFF (dekodira se u 0)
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

  // ----------------------------------------------------------------- start ---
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

    // 1) RTP endpoint (mora slušati PRIJE nego Asterisk počne slati)
    this.rtp = new RtpEndpoint({
      port: this.rtpPort,
      sampleRate: this.cfg.audio.sipRate,
      frameMs: this.cfg.audio.chunkMs,
      codec: 'ulaw',
    });
    this.rtp.on('audio', (payload: Buffer) => this.onRtpAudio(payload));
    this.rtp.on('error', (err: Error) => this.fail(`RTP: ${err.message}`));
    await this.rtp.start();

    // 2) Odgovori na poziv prije nego napravimo bridge (brži pozdrav)
    await this.ari.answer(this.channel.id);

    // 3) Bridge + external media
    const bridge = await this.ari.createBridge('mixing');
    this.bridgeId = bridge.id;
    this.store.updateCall(this.id, { bridge_id: bridge.id });

    // format=ulaw: statički RTP payload type 0 — nema nagađanja dinamičkog PT-a
    const media = await this.ari.createExternalMedia({
      externalHost: `${this.cfg.ari.externalHost}:${this.rtpPort}`,
      format: 'ulaw',
      direction: 'both',
    });
    this.mediaChannelId = media.id;

    await this.ari.addChannelToBridge(bridge.id, this.channel.id);
    await this.ari.addChannelToBridge(bridge.id, media.id);
    log.info(`Poziv ${this.id}: bridge ${bridge.id}, external media ${media.id} -> UDP ${this.rtpPort}`);

    // 4) Gemini (ili echo)
    if (this.mode === 'gemini') {
      await this.startGemini();
    } else {
      this.setPhase('listening');
      log.info(`Poziv ${this.id}: echo režim (bez Gemini ključa) — vraćam audio nazad.`);
      // Bez AI glasa pozivaoc ne bi čuo ništa i pomislio bi da poziv ne radi.
      // Zvuk "beep" je jasan signal: veza je uspostavljena, radi echo test.
      try {
        await this.ari.play(this.channel.id, 'sound:beep');
      } catch {
        /* zvuk nije kritičan */
      }
    }

    // 5) Tempirani izlaz audio prema Asterisku (20 ms), sa tišinom kad nema podataka.
    //    setTimeout sa apsolutnim vremenom (a ne setInterval) jer setInterval na
    //    Windows/WSL "plesa" — audio tada ide u neravnomjernim rafalima i zvuči isprekidano.
    const tickMs = this.cfg.audio.chunkMs;
    const frameBytes = Math.round((this.cfg.audio.sipRate * tickMs) / 1000);
    let nextTick = Date.now() + tickMs;

    const pump = (): void => {
      if (this.ended || !this.rtp) return;

      // statistika tempiranja: kasni li slanje? (mreža/CPU mogu praviti "rupe")
      const lateness = Date.now() - nextTick;
      if (lateness > this.paceMaxLateMs) this.paceMaxLateMs = lateness;
      if (lateness > tickMs) this.paceLateTicks++;
      this.paceTicks++;

      // Ako smo zakasnili, pošalji onoliko frame-ova koliko treba (najviše 3), pa nastavi.
      let sent = 0;
      // Ako je proces zastao (Windows/WSL zna napraviti 300-600 ms), nadoknadi do 8 frame-ova
      // (160 ms) umjesto da preskočiš vrijeme — preskakanje je zvučalo kao prekid.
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
        // Nivo sopstvenog glasa — služi da razlikujemo kupca od eha našeg glasa.
        this.outLevelDb = this.outLevelDb * 0.8 + rmsDbfs(ulawBufferToPcm(frame)) * 0.2;
        nextTick += tickMs;
        sent++;
      }

      // Ako smo daleko iza (duži zastoj), poravnaj sat sa stvarnim vremenom.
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
          // AI je utihnula u sred razgovora (mreža, limit, sesija istekla) —
          // tiho se ponovo spajamo da kupac ne ostane u tišini.
          void this.ponovnoSpajanje(reason);
        },
      },
    });

    // Pozdrav samo na prvom spajanju — poslije prekida veze ne pozdravljamo ponovo.
    if (this.pozdravljeno) return;
    this.pozdravljeno = true;
    this.setPhase('greeting');
    // Live API ne pozdravlja sam — damo modelu znak da započne razgovor.
    this.gemini.sendText(
      `[SISTEM] Pozivaoc je upravo uspostavio telefonski poziv sa Giga.ba. ` +
        `Započni razgovor pozdravom: "${this.settings.openingMessage}" i kratko pitaj kako možeš pomoći. ` +
        `Ne dodavaj ništa drugo u prvoj rečenici.`,
    );
  }

  /**
   * Ponovno spajanje kad Gemini sesija padne u sred razgovora.
   *
   * Zašto: dešavalo se da asistentica utihne na pola razgovora (sesija zatvorena
   * zbog mreže ili limita) i kupac ostane sam na liniji. Sada se tiho spojimo
   * ponovo i nastavimo, uz kratku rečenicu da kupac zna da smo tu.
   */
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
      // probaj još jednom kasnije
      setTimeout(() => void this.ponovnoSpajanje('pokušaj 2'), 800);
      return;
    }
    this.reconnectInFlight = false;
  }

  /**
   * ZAŠTITA OD IZMIŠLJANJA.
   *
   * 20.12.2026: asistentica je bez ijednog poziva alata izmislila artikle
   * („Gejmerski sto E-Sport", „ULTRADESK DESTROYER") kojih nema na giga.ba.
   * Sada provjeravamo: ako je izgovorila cijenu ili naziv bez podataka, šaljemo
   * modelu ispravku da odmah kaže tačno stanje, a greška ide u log.
   */
  private provjeriIzmisljanje(): void {
    if (this.ended || !this.gemini) return;
    const tekst = this.liveOutTranscript.trim();
    if (!tekst) return;
    const pominjeCijenu = /\b\d{2,5}\s*(km|maraka|marke)\b/i.test(tekst) || /\bmaraka\b/i.test(tekst);
    const pominjeArtikal =
      /(stol|stolic|ormar|komod|krevet|polica|tepih|jelka|trosjed|sofa|fotelj|madrac)/i.test(tekst);
    // Pominjanje BRENDA bez provjere je isti prekršaj (npr. „mislite li na UNIQ?")
    // kad je kupac tražio sasvim drugi model (20.12.2026 — „Codul" -> UNIQ).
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
    // Krug SA alatom: provjeri da li AI pominje brend koji ALAT NIJE vratio
    // (20.12.2026 — traženo „SHYN ogledalo", a izgovoreno „SHINEZA TV KOMODA").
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
      // 19.12.2026: „Sekund" je zvučalo robotski jer se ponavljalo u svakom koraku.
      '- Kada moraš provjeriti podatke (poziv alata), reci kratko da provjeravaš — ali NIKADA ne izgovaraj ' +
        'riječ "sekund". Mijenjaj izraz: "Momenat.", "Samo trenutak.", "Da provjerim.", "Samo da vidim." ' +
        'Nikada ne ponavljaj istu frazu dva puta u istom razgovoru.',
      // 19.12.2026: model je izmišljao boje (stol „u plavoj" koja ne postoji).
      '- BOJE: reci SAMO boju koja piše u polju "boje" tog proizvoda. Ako polja nema, reci da boja nije navedena. ' +
        'Nikada ne izmišljaj boju i ne prenosи boje drugih artikala (stolica iz seta) na ovaj artikal.',
      '- Govori tempom normalnog razgovora, ne brže. Bolje malo sporije i jasnije nego brzo i nejasno.',
      // ── NARUDŽBA: redoslijed koji se ne preskače ──
      '- NARUDŽBA ide STROGO po redu, jedan podatak po jedan: ime, prezime, telefon, ADRESA (ulica i broj), ' +
        'POŠTANSKI BROJ. Ako kupac ne zna poštanski broj, traži NAZIV GRADA. Nikad ne traži dva podatka u istoj rečenici.',
      '- POPUST NA KOLIČINU (isti artikal, ista boja, iste dimenzije): 2-4 komada 5%, 5-9 komada 7%, ' +
        '10 i više 10%. Veći popust ne postoji — ne obećavaj ga. Iznos i uštedu uzmi iz alata za narudžbu.',
      // Obračun: model NIKAD ne računa u glavi (16.12.2026 — pogrešno je sabrao i izostavio popust).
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

  // ------------------------------------------------------------- audio in ---
  private onRtpAudio(payload: Buffer): void {
    if (this.ended) return;
    this.lastInboundAt = Date.now();
    if (this.rtpInLogged++ === 0) {
      log.info(`Poziv ${this.id}: prvi audio paket stigao iz telefonije (${payload.length} B).`);
    }

    // ulaw -> PCM16 8 kHz (za mjerenje nivoa i za Gemini)
    const pcm8k = ulawBufferToPcm(payload);
    const level = rmsDbfs(pcm8k);
    if (level > -70) this.emit('inboundLevel', level);

    // --- LOKALNO PREKIDANJE -----------------------------------------
    // Provjerava se prije svega ostalog i ne zavisi od Gemini-ja: ako kupac
    // govori dok asistentica govori, ona ućuti odmah. Rješava „neće da prestane
    // da priča kad je prekinem" (posebno dok čita spisak proizvoda).
    this.provjeriPrekid(level);

    if (this.mode === 'echo') {
      this.outQueue = Buffer.concat([this.outQueue, payload]);
      this.trimQueue();
      return;
    }
    if (!this.gemini) return;

    // Polu-duplex zaštita (isključena po defaultu): dok asistentica govori, mikrofon
    // se ne šalje modelu. Rješava slučaj kada zvuk iz zvučnika uđe u mikrofon i
    // model sam sebe prekine (zvuči kao da "guta" riječi). Cijena: nema prekidanja.
    if (this.cfg.audio.halfDuplex && this.phase === 'speaking') return;

    const up = this.inResampler.process(pcm8k);
    if (up.length) {
      this.gemini.sendAudio(up);
      // Pamti govor kupca (max 30 s) — iz njega poslije pravimo TAČAN transkript.
      // Snimamo SAMO dok asistentica ne govori — inače u snimak uđe njen glas
      // iz zvučnika, pa transkript postane besmislica („sto" -> „100").
      const asistenticaGovori = this.phase === 'speaking' || this.outQueue.length > 0;
      if (!asistenticaGovori && level > -55 && this.userAudioBytes < 16000 * 2 * 30) {
        this.userAudio.push(Buffer.from(up));
        this.userAudioBytes += up.length;
      }
    }
    if (level > -45 && this.phase === 'listening') {
      // govor korisnika — ne mijenjamo fazu agresivno, samo javljamo UI-u
      this.emit('userSpeaking', level);
    }
    // Dijagnostika eha: ako je nivo visok dok asistentica govori, vjerovatno se
    // njen glas vraća kroz zvučnik u mikrofon (tada pomaze AUDIO_HALF_DUPLEX=1).
    if (this.phase === 'speaking' && level > -30) this.echoTicks++;
  }

  private provjeriPrekid(level: number): void {
    if (!this.cfg.audio.bargeIn) return;
    const govoriAsistentica = this.outQueue.length > 0 || this.phase === 'speaking';
    if (!govoriAsistentica) {
      this.bargeInStart = 0;
      return;
    }
    // Prag je viši od eha sopstvenog glasa, pa se AI ne prekida sama od sebe.
    if (level <= this.cfg.audio.bargeInDb) {
      this.bargeInStart = 0;
      return;
    }
    // Eho zaštita: ako je ulaz jedva glasniji od onoga što mi upravo emitujemo,
    // to je naš glas iz zvučnika, a ne kupac — ne prekidaj.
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

    // Kupac stvarno govori — prekidaj.
    this.bargeInStart = 0;
    this.prekida++;
    const bilo = this.outQueue.length;
    this.ugasiMekano(25);
    this.suppressOutUntil = sad + 400; // odbaci rep prekinute rečenice
    this.flushTranscript();
    this.setPhase('listening');
    log.info(`Poziv ${this.id}: kupac prekinuo — obrisano ${bilo} B odlaznog audija (${this.prekida}. prekid).`);
    this.emit('interrupted');
    // Javi modelu da je prekinut, da ne nastavi gdje je stao.
    this.gemini?.interrupt?.();
  }

  // ------------------------------------------------------------ audio out ---
  private onGeminiAudio(pcm: Buffer): void {
    if (this.ended) return;
    // Poslije lokalnog prekida kratko odbacujemo audio — to je rep prekinute rečenice.
    if (this.suppressOutUntil > Date.now()) return;
    // Mjeri stvarnu latenciju: koliko ms od kraja kupčeve rečenice do prvog glasa.
    if (this.lastUserSpeechEndAt > 0) {
      const ms = Date.now() - this.lastUserSpeechEndAt;
      this.lastUserSpeechEndAt = 0;
      log.info(`Poziv ${this.id}: odgovor za ${ms} ms (od kraja rečenice do prvog glasa).`);
    }
    if (this.phase !== 'speaking') this.setPhase('speaking');
    const down = this.outResampler.process(pcm); // 24k -> 8k PCM16
    if (down.length) {
      const ulaw = pcmBufferToUlaw(down);
      this.outQueue = Buffer.concat([this.outQueue, ulaw]);
      const secs = this.outQueue.length / this.cfg.audio.sipRate;
      if (secs > this.paceMaxQueueSec) this.paceMaxQueueSec = secs;
      if (this.recordOut) {
        this.recordOut.write(ulaw);
        this.recordedBytes += ulaw.length;
      }
      this.trimQueue();
    }
    this.lastOutboundAt = Date.now();
  }

  /** Snimi odlazni audio (µ-law 8 kHz) u WAV — za mjerenje kvaliteta. */
  private startRecording(): void {
    if (!this.cfg.audio.recordCalls) return;
    try {
      const dir = this.cfg.audio.recordDir;
      mkdirSync(dir, { recursive: true });
      const path = join(dir, `${this.id}-out.wav`);
      const stream = createWriteStream(path);
      stream.write(Buffer.alloc(44));
      this.recordPath = path;
      this.recordOut = stream;
      this.recordedBytes = 0;
      log.info(`Poziv ${this.id}: snimam odlazni audio -> ${path}`);
    } catch (e) {
      log.warn(`Snimanje nije pocelo: ${(e as Error).message}`);
    }
  }

  private finishRecording(): void {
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
        /* ignore */
      }
    });
  }

  /**
   * Zaštita od prekomjernog reda.
   *
   * RANIJE: rezalo se na 4 s i to je ODSTRANJIVALO govor ("prekida kad čita katalog").
   * SADA: model smije biti ispred realnog vremena — zvuk se čuva i šalje tempom telefona.
   * Red se prazni samo ako pređe 25 s (što znači da telefon ne prima, pa je poziv ionako propao).
   */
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

  /**
   * MEKANO GAŠENJE — umjesto naglog reza.
   *
   * 20.12.2026: kad se red isprazni u sred riječi, zvuk „zakrči" (pukne).
   * Zato zadržimo zadnjih ~20 ms, stišamo ih postepeno i pustimo da se odsviraju.
   */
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
      /* ako ne uspije, ostaje tišina */
    }
  }

  /** Barge-in: model je prekinut — odmah prekini reprodukciju. */
  private handleInterruption(): void {
    if (this.outQueue.length > 0) log.info(`Poziv ${this.id}: prekid — gasim ${this.outQueue.length} B odlaznog audija.`);
    this.ugasiMekano(25);
    this.flushTranscript();
    this.setPhase('listening');
    this.emit('interrupted');
  }

  // -------------------------------------------------------- tool handling ---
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
      this.store.addMessage(this.id, 'tool', JSON.stringify(response).slice(0, 4000), call.name);
      responses.push({ id: call.id, name: call.name, response });
      this.emit('tool', { name: call.name, args: call.args });
    }

    // Audio koji je model pripremio PRIJE rezultata alata je zastario — ali SAMO
    // ako ga ima mnogo (dulji odgovor). Kratka najava („Momenat.") mora da se
    // izgovori do kraja; ranije je brisanje seklo riječ na pola (19.12.2026).
    // 20.12.2026: 1,2 s je bilo prekratko — sjeklo je „Momenat, samo da provjerim
    // tu informaciju" na pola riječi. Kratimo samo stvarno dug, zastario govor.
    const kratkaNajava = this.cfg.audio.sipRate * 6; // ~6 s zvuka
    if (this.outQueue.length > kratkaNajava) {
      log.info(`Poziv ${this.id}: gasim ${this.outQueue.length} B zastarjelog audija prije odgovora alata.`);
      this.ugasiMekano(30);
      this.suppressOutUntil = Date.now() + 120;
    }
    this.toolsThisTurn += responses.length;
    // Zapamti TAČNE nazive iz rezultata alata — model smije govoriti samo o njima.
    this.dozvoljeniNazivi.clear();
    for (const r of responses) {
      const json = JSON.stringify(r.response);
      for (const m of json.matchAll(/"(?:naziv|title)"\s*:\s*"([^"]{4,120})"/g)) {
        this.dozvoljeniNazivi.add(m[1]!.toUpperCase());
      }
    }
    this.gemini.sendToolResponse(responses);
    this.emit('update', this.snapshot());
  }

  // ---------------------------------------------------------- transkripti ---
  /** Da li transkript nije naš jezik (drugo pismo ili same besmislene riječi)? */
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

    // Pravila administratora: kada kupac pomenu temu iz pravila, pošalji modelu
    // kratak podsjetnik (bez traženja odgovora) — najviše jednom po pravilu u pozivu.
    if (role === 'user' && finished) this.lastUserSpeechEndAt = Date.now();

    // --- NERAZUMLJIV GOVOR ---------------------------------------------
    // Gemini povremeno prepozna potpuno drugi jezik (npr. amharski znakovi).
    // Tada model nastavi da izmišlja temu — bolje je stati i zamoliti ponavljanje.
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

  /**
   * Tačan transkript govora kupca (asinhrono — ne koči razgovor).
   * Gemini Live uz native-audio model daje loš bosanski transkript, pa snimak
   * govora kupca prepisuje tekst-model i prepisuje unos u bazi.
   */
  private fixTranscriptAsync(): void {
    if (this.sttInFlight || !this.userAudio.length) return;
    const pcm = Buffer.concat(this.userAudio);
    this.userAudio = [];
    this.userAudioBytes = 0;
    if (pcm.length < 16000) return; // kraće od 0.5 s — nije govor

    // Ako narudžba još nema ime ili prezime, kupac vjerovatno upravo izgovara
    // ime i prezime — tada tražimo transkript sa uputom za imena (tačnija slova).
    let namjena: 'ime' | undefined;
    try {
      const radna = this.store.getOrderDraft(this.id);
      const bezImena = !radna.ime || !radna.prezime;
      const kratko = pcm.length / 2 / 16000 < 3;
      if (bezImena && kratko) namjena = 'ime';
    } catch {
      /* nije kritično */
    }

    this.sttInFlight = true;
    void transcribeAccurate(this.cfg.gemini.apiKey, this.cfg.gemini.textModel, pcm, 16000, 12000, namjena)
      .then((text) => {
        if (!text) return;
        if (this.store.replaceLastUserMessage(this.id, text)) {
          this.emit('transcript', { callId: this.id, role: 'user', text, finished: true });
          log.info(`Poziv ${this.id}: transkript kupca ispravljen -> "${text.slice(0, 70)}"`);
        }
      })
      .catch(() => {})
      .finally(() => {
        this.sttInFlight = false;
      });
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

  // ------------------------------------------------------------- kraj ------
  private fail(message: string): void {
    this.errorMessage = message;
    log.error(`Poziv ${this.id}: ${message}`);
    this.setPhase('error');
  }

  /** Prekini poziv iz gateway-a (npr. admin "završi poziv"). */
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

    // Dijagnostika eha: mnogo glasnih frame-ova dok je AI govorila znači da se
    // njen glas vraća kroz zvučnik u mikrofon (i model tada sam sebe prekida).
    if (this.echoTicks > 25) {
      log.warn(
        `Poziv ${this.id}: ${this.echoTicks} frame-ova eha dok je AI govorila ` +
          `(~${Math.round((this.echoTicks * this.cfg.audio.chunkMs) / 1000)} s). ` +
          'Ako se glas prekida, postavi AUDIO_HALF_DUPLEX=1 ili koristi slušalice.',
      );
    }

    // Eksplicitno zatvori external media kanal — inače zaostane u Stasis-u i
    // drži RTP port zauzet za sljedeće pozive.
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
