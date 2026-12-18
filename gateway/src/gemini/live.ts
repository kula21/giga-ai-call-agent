/**
 * Gemini Live API sesija (bidirekcioni audio preko WebSocketa).
 *
 * Napomene:
 *  - Model, glas i jezik se NE hardkodiraju: dolaze iz .env / dashboarda.
 *  - SDK se koristi kroz tanki wrapper da bismo na jednom mjestu uhvatili
 *    razlike u imenima polja između verzija SDK-a (`audio` / `mediaChunks`).
 *  - Prekidanje AI-ja: `serverContent.interrupted` -> odmah javljamo pozivaocu
 *    (call session) da isprazni odlazni audio i prekine reprodukciju.
 */
import { GoogleGenAI, Modality } from '@google/genai';
import { clearGeminiError, setGeminiError } from './health.ts';
import { logger } from '../util/logger.ts';

const log = logger('gemini');

export interface GeminiToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface GeminiLiveOptions {
  apiKey: string;
  model: string;
  voice: string;
  languageCode?: string;
  temperature: number;
  systemPrompt: string;
  inputTranscription: boolean;
  outputTranscription: boolean;
  /** Koliko tišine čeka prije nego zaključi da je kupac završio rečenicu (ms). */
  vadSilenceMs?: number;
  /** Koliko audio snimka prije početka govora zadržava (ms) — sprječava odsijecanje prvog sloga. */
  vadPrefixMs?: number;
  /** 0 = model ne "razmišlja" prije govora (brži odgovor). */
  thinkingBudget?: number;
  tools: unknown[];
  /** Stopa izlaznog audio PCM-a koju model vraća (24000 Hz). */
  outputSampleRate: number;
  callbacks: {
    onOpen?: () => void;
    onAudio: (pcm: Buffer, rate: number) => void;
    onInputTranscript?: (text: string, finished: boolean) => void;
    onOutputTranscript?: (text: string, finished: boolean) => void;
    onInterrupted?: () => void;
    onTurnComplete?: () => void;
    onToolCall?: (calls: GeminiToolCall[]) => void;
    onError?: (err: Error) => void;
    onClose?: (reason: string) => void;
    onUsage?: (meta: Record<string, unknown>) => void;
  };
}

export type GeminiState = 'connecting' | 'open' | 'closed' | 'error';

export class GeminiLiveSession {
  private session: any;
  private audioShape: 'audio' | 'media' | null = null;
  private _state: GeminiState = 'connecting';
  private _lastError: string | null = null;
  private _turns = 0;

  private opts: GeminiLiveOptions;

  private constructor(opts: GeminiLiveOptions) {
    this.opts = opts;
  }

  get state(): GeminiState {
    return this._state;
  }
  get lastError(): string | null {
    return this._lastError;
  }
  get turns(): number {
    return this._turns;
  }

  static async connect(opts: GeminiLiveOptions): Promise<GeminiLiveSession> {
    const wrapper = new GeminiLiveSession(opts);
    await wrapper.open();
    return wrapper;
  }

  private async open(): Promise<void> {
    const { opts } = this;
    if (!opts.apiKey) throw new Error('GEMINI_API_KEY nije postavljen.');

    const ai = new GoogleGenAI({ apiKey: opts.apiKey });

    const config: Record<string, unknown> = {
      responseModalities: [Modality.AUDIO],
      systemInstruction: { parts: [{ text: opts.systemPrompt }] },
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: opts.voice } },
      },
      temperature: opts.temperature,
      tools: opts.tools,
    };
    if (opts.languageCode) {
      (config.speechConfig as Record<string, unknown>).languageCode = opts.languageCode;
    }
    if (opts.inputTranscription) config.inputAudioTranscription = {};
    if (opts.outputTranscription) config.outputAudioTranscription = {};

    // Detekcija govora: podrazumijevano model čeka predugo tišine prije odgovora,
    // pa kupac osjeća "mrtav zrak". 300 ms je prirodno kao u ljudskom razgovoru.
    config.realtimeInputConfig = {
      automaticActivityDetection: {
        startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
        endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH',
        prefixPaddingMs: opts.vadPrefixMs ?? 40,
        silenceDurationMs: opts.vadSilenceMs ?? 300,
      },
    };

    // Bez "razmišljanja" prije govora — za telefonski razgovor je brzina važnija.
    if (opts.thinkingBudget !== undefined) {
      config.thinkingConfig = { thinkingBudget: opts.thinkingBudget };
    }

    log.info(
      `Spajam Gemini Live: model=${opts.model} voice=${opts.voice} ` +
        `tisina=${opts.vadSilenceMs ?? 300}ms razmisljanje=${opts.thinkingBudget ?? 'default'}`,
    );

    this.session = await ai.live.connect({
      model: opts.model,
      config: config as never,
      callbacks: {
        onopen: () => {
          this._state = 'open';
          log.info('Gemini Live sesija otvorena.');
          opts.callbacks.onOpen?.();
        },
        onmessage: (msg: any) => this.handleMessage(msg),
        onerror: (e: any) => {
          const err = e instanceof Error ? e : new Error(e?.message ?? 'Gemini WS greška');
          this._lastError = err.message;
          this._state = 'error';
          log.error(`Gemini Live greška: ${err.message}`);
          setGeminiError(err.message);
          opts.callbacks.onError?.(err);
        },
        onclose: (e: any) => {
          const reason = e?.reason ? String(e.reason) : 'zatvoreno';
          this._state = 'closed';
          log.info(`Gemini Live sesija zatvorena: ${reason}`);
          if (/not valid|credits|depleted|permission|quota|429|403|402/i.test(reason)) setGeminiError(reason);
          opts.callbacks.onClose?.(reason);
        },
      },
    });
  }

  private handleMessage(msg: any): void {
    const cb = this.opts.callbacks;
    // stigao stvarni audio -> veza i ključ rade, očisti zadnju grešku
    if (msg?.serverContent?.modelTurn) clearGeminiError();

    if (msg.setupComplete) {
      this._state = 'open';
      log.debug('Gemini setupComplete.');
    }

    // --- izlazni audio + transkript modela -------------------------------
    const serverContent = msg.serverContent;
    if (serverContent) {
      if (serverContent.interrupted) {
        log.debug('Gemini: interrupted (barge-in).');
        cb.onInterrupted?.();
      }

      const parts = serverContent.modelTurn?.parts ?? [];
      for (const part of parts) {
        const inline = part.inlineData ?? part.inline_data;
        if (inline?.data) {
          const pcm = Buffer.from(inline.data, 'base64');
          cb.onAudio(pcm, parseRate(inline.mimeType) ?? this.opts.outputSampleRate);
        }
      }

      const inT = serverContent.inputTranscription;
      if (inT?.text) cb.onInputTranscript?.(String(inT.text), Boolean(inT.finished));

      const outT = serverContent.outputTranscription;
      if (outT?.text) cb.onOutputTranscript?.(String(outT.text), Boolean(outT.finished));

      if (serverContent.turnComplete) {
        this._turns++;
        cb.onTurnComplete?.();
      }
    }

    // --- poziv alata ----------------------------------------------------
    const toolCalls = msg.toolCall?.functionCalls;
    if (Array.isArray(toolCalls) && toolCalls.length > 0) {
      const calls: GeminiToolCall[] = toolCalls.map((fc: any) => ({
        id: String(fc.id ?? ''),
        name: String(fc.name ?? ''),
        args: (fc.args ?? {}) as Record<string, unknown>,
      }));
      log.info(`Gemini traži alate: ${calls.map((c) => c.name).join(', ')}`);
      cb.onToolCall?.(calls);
    }

    if (msg.usageMetadata) cb.onUsage?.(msg.usageMetadata as Record<string, unknown>);
  }

  /** Pošalji PCM16 16 kHz mono audio prema modelu. */
  sendAudio(pcm16k: Buffer): void {
    if (this._state !== 'open' || !this.session) return;
    if (pcm16k.length === 0) return;
    const blob = { data: pcm16k.toString('base64'), mimeType: 'audio/pcm;rate=16000' };
    this.rawSend({ audio: blob }, blob);
  }

  /**
   * Probaj slati audio; ako SDK ne prihvati primarni oblik, probaj `media`.
   * Provjereno protiv @google/genai 1.52.0:
   *   LiveSendRealtimeInputParameters = { media?, audio?, audioStreamEnd?, video?, text?, ... }
   *   Blob = { data?, mimeType?, displayName? }
   */

  /** Pošalji tekst (koristi se za početni pozdrav i sistemske intervencije). */
  sendText(text: string): void {
    if (this._state !== 'open' || !this.session) return;
    try {
      this.session.sendClientContent({
        turns: [{ role: 'user', parts: [{ text }] }],
        turnComplete: true,
      });
    } catch (err) {
      log.warn(`sendClientContent nije uspio: ${(err as Error).message}`);
    }
  }

  /**
   * Pošalji kontekst BEZ traženja odgovora (turnComplete: false).
   * Koristi se za pravila administratora koja se aktiviraju usred razgovora,
   * da model ne bi počeo novu repliku samo zbog napomene.
   */
  sendContext(text: string): void {
    if (this._state !== 'open' || !this.session) return;
    try {
      this.session.sendClientContent({
        turns: [{ role: 'user', parts: [{ text }] }],
        turnComplete: false,
      });
    } catch (err) {
      log.warn(`sendContext nije uspio: ${(err as Error).message}`);
    }
  }

  /** Vrati rezultat alata modelu. */
  sendToolResponse(responses: Array<{ id: string; name: string; response: Record<string, unknown> }>): void {
    if (this._state !== 'open' || !this.session) return;
    try {
      this.session.sendToolResponse({ functionResponses: responses });
    } catch (err) {
      log.warn(`sendToolResponse nije uspio: ${(err as Error).message}`);
    }
  }

  /**
   * SDK je mijenjao ime polja za realtime audio (`audio`, `mediaChunks`, `media`).
   * Probamo poznate oblike jednom i zapamtimo onaj koji radi.
   */
  private rawSend(primary: Record<string, unknown>, blob: { data: string; mimeType: string }): void {
    const shapes: Array<{ key: string; value: Record<string, unknown> }> = [
      { key: 'audio', value: primary },
      { key: 'media', value: { media: blob } },
    ];
    const ordered = this.audioShape
      ? shapes.filter((s) => s.key === this.audioShape).concat(shapes.filter((s) => s.key !== this.audioShape))
      : shapes;

    for (const shape of ordered) {
      try {
        this.session.sendRealtimeInput(shape.value);
        if (this.audioShape !== shape.key) {
          this.audioShape = shape.key as 'audio' | 'media';
          log.info(`Gemini realtime audio format: "${shape.key}"`);
        }
        return;
      } catch {
        // probaj sljedeći oblik
      }
    }
    log.warn('Nijedan poznati oblik sendRealtimeInput nije prihvaćen — audio se ne šalje.');
  }

  /**
   * Javi modelu da je kupac počeo govoriti — time prekida tekući odgovor.
   *
   * Zašto: Gemini nekad ne pošalje `interrupted` dok čita duži spisak proizvoda,
   * pa asistentica nastavi pričati preko kupca. Ovo je aktivan prekid, ne čeka
   * da server sam shvati da je kupac preuzeo riječ.
   */
  interrupt(): void {
    if (this._state !== 'open' || !this.session) return;
    try {
      this.session.sendRealtimeInput({ activityStart: {} });
      log.info('Gemini: poslan prekid (activityStart) — model prekida odgovor.');
    } catch (err) {
      log.debug(`interrupt(): ${(err as Error).message}`);
    }
  }

  close(): void {
    if (this._state === 'closed') return;
    this._state = 'closed';
    try {
      this.session?.close();
    } catch (err) {
      log.debug(`close(): ${(err as Error).message}`);
    }
  }
}

function parseRate(mimeType: string | undefined): number | null {
  if (!mimeType) return null;
  const m = /rate=(\d+)/.exec(mimeType);
  return m ? Number(m[1]) : null;
}
