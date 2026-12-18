/**
 * Konfiguracija gateway-a — čita .env, validira i izlaže tipiziran objekat.
 * NIKAD ne izlaže tajne prema frontendu (vidi publicView()).
 */
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
/** E:\giga-ai-voice  (gateway/src/config -> gateway -> root) */
export const PROJECT_ROOT = resolve(HERE, '..', '..', '..');

/**
 * Modeli koji se spajaju ali NE DAJU ZVUK (provjereno 16–18.12.2026).
 * Ako neko u .env upiše jedan od njih, poziv se normalno podigne ali AI ćuti —
 * to je najteža greška za prepoznati, pa je ovdje tvrdo blokiramo.
 */
const NEISPRAVNI_MODELI = new Set([
  'gemini-3.1-flash-live-preview',
  'gemini-3.8-live',
  'gemini-3.8-live-extended-thinking',
  'gemini-4-live',
  'gemini-live-1',
]);

const ISPRAVAN_MODEL = 'gemini-2.5-flash-native-audio-latest';

function odaberiModel(izEnv: string): string {
  const m = (izEnv || '').trim();
  if (!m) return ISPRAVAN_MODEL;
  if (NEISPRAVNI_MODELI.has(m)) {
    // eslint-disable-next-line no-console
    console.warn(
      `[config] GEMINI_LIVE_MODEL=${m} ne vraća zvuk ni transkript. ` +
        `Koristim ${ISPRAVAN_MODEL} (ispravi .env da ovo upozorenje nestane).`,
    );
    return ISPRAVAN_MODEL;
  }
  return m;
}

function str(name: string, fallback = ''): string {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}

function num(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function bool(name: string, fallback = false): boolean {
  const v = (process.env[name] ?? '').trim().toLowerCase();
  if (v === '') return fallback;
  return ['1', 'true', 'yes', 'on', 'da'].includes(v);
}

function absPath(p: string): string {
  return isAbsolute(p) ? p : resolve(PROJECT_ROOT, p);
}

export interface GatewayConfig {
  projectRoot: string;
  logLevel: string;
  http: { port: number; bind: string };
  ari: {
    url: string;
    username: string;
    password: string;
    app: string;
    /** Adresa koju Asterisk koristi da pošalje RTP do gateway-a (externalMedia). */
    externalHost: string;
    /** Opseg lokalnih UDP portova za RTP gateway-a. */
    rtpPortStart: number;
    rtpPortEnd: number;
  };
  audio: {
    sipRate: number;
    geminiInRate: number;
    geminiOutRate: number;
    chunkMs: number;
    halfDuplex: boolean;
    /** Lokalno prekidanje: kupac govori -> AI odmah ućuti (ne čeka Gemini). */
    bargeIn: boolean;
    /** Nivo govora (dBFS) iznad kojeg se smatra da kupac govori. */
    bargeInDb: number;
    /** Koliko ms govora mora trajati da bi se prekinulo (da kašalj ne prekida). */
    bargeInMs: number;
    recordCalls: boolean;
    recordDir: string;
  };
  gemini: {
    apiKey: string;
    model: string;
    /** Tekst-model za tačan transkript i za generisanje triggera pravila. */
    textModel: string;
    voice: string;
    languageCode: string;
    temperature: number;
    inputTranscription: boolean;
    outputTranscription: boolean;
    vadSilenceMs: number;
    vadPrefixMs: number;
    thinkingBudget: number;
  };
  echoMode: boolean;
  catalog: {
    baseUrl: string;
    endpoint: string;
    pageSize: number;
    maxPages: number;
    timeoutMs: number;
    userAgent: string;
    refreshMinutes: number;
  };
  dbPath: string;
  privacy: { storeTranscripts: boolean; retentionDays: number };
  firebase: {
    enabled: boolean;
    databaseUrl: string;
    secret: string;
  };
}

export function loadConfig(): GatewayConfig {
  const cfg: GatewayConfig = {
    projectRoot: PROJECT_ROOT,
    logLevel: str('LOG_LEVEL', 'info'),
    http: {
      port: num('GATEWAY_HTTP_PORT', 4001),
      bind: str('GATEWAY_HTTP_BIND', '0.0.0.0'),
    },
    ari: {
      url: str('ARI_URL', 'http://127.0.0.1:8090/ari').replace(/\/+$/, ''),
      username: str('ARI_USERNAME', 'gigaai'),
      password: str('ARI_PASSWORD', 'gigaai-local-dev-CHANGE-ME'),
      app: str('ARI_APP', 'giga-voice'),
      externalHost: str('ARI_EXTERNAL_HOST', '127.0.0.1'),
      rtpPortStart: num('ARI_RTP_PORT_START', 40000),
      rtpPortEnd: num('ARI_RTP_PORT_END', 40100),
    },
    audio: {
      sipRate: num('AUDIO_SAMPLE_RATE_SIP', 8000),
      geminiInRate: num('AUDIO_SAMPLE_RATE_GEMINI_IN', 16000),
      geminiOutRate: num('AUDIO_SAMPLE_RATE_GEMINI_OUT', 24000),
      chunkMs: num('AUDIO_CHUNK_MS', 20),
      // Ako zvuk iz zvučnika ulazi u mikrofon (AI sama sebe prekida) → postavi na 1.
      halfDuplex: bool('AUDIO_HALF_DUPLEX', false),
      // Prekidanje AI-ja dok govori: rješava „neće da prestane kad je prekinem".
      bargeIn: bool('AUDIO_LOCAL_BARGE_IN', true),
      bargeInDb: num('AUDIO_BARGE_IN_DB', -30),
      bargeInMs: num('AUDIO_BARGE_IN_MS', 180),
      // AUDIO_RECORD_CALLS=1 snima odlazni zvuk svakog poziva u .runtime/recordings
      recordCalls: bool('AUDIO_RECORD_CALLS', false),
      recordDir: str('AUDIO_RECORD_DIR', './.runtime/recordings'),
    },
    gemini: {
      apiKey: str('GEMINI_API_KEY'),
      // 16.12.2026: 3.1-flash-live je brži (0.9 s vs 2.0 s), ali NE vraća transkript i slabije
      // razumije bosanski — zato je default 2.5 native audio (tačnost prije brzine).
      model: odaberiModel(str('GEMINI_LIVE_MODEL', 'gemini-2.5-flash-native-audio-latest')),
      textModel: str('GEMINI_TEXT_MODEL', 'gemini-3.5-flash-lite'),
      voice: str('GEMINI_VOICE', 'Aoede'),
      languageCode: str('GEMINI_LANGUAGE_CODE'),
      temperature: num('GEMINI_TEMPERATURE', 0.7),
      inputTranscription: bool('GEMINI_ENABLE_INPUT_TRANSCRIPTION', true),
      outputTranscription: bool('GEMINI_ENABLE_OUTPUT_TRANSCRIPTION', true),
      vadSilenceMs: num('GEMINI_VAD_SILENCE_MS', 300),
      vadPrefixMs: num('GEMINI_VAD_PREFIX_MS', 40),
      thinkingBudget: num('GEMINI_THINKING_BUDGET', 0),
    },
    echoMode: bool('GATEWAY_ECHO_MODE', false),
    catalog: {
      baseUrl: str('GIGA_BASE_URL', 'https://giga.ba').replace(/\/+$/, ''),
      endpoint: str('GIGA_CATALOG_ENDPOINT', '/products.json'),
      pageSize: num('GIGA_CATALOG_PAGE_SIZE', 250),
      maxPages: num('GIGA_CATALOG_MAX_PAGES', 20),
      timeoutMs: num('GIGA_FETCH_TIMEOUT_MS', 20000),
      userAgent: str('GIGA_USER_AGENT', 'GigaAIVoice/0.1 (interni test)'),
      refreshMinutes: num('GIGA_CATALOG_REFRESH_MINUTES', 0),
    },
    dbPath: absPath(str('DB_PATH', './data/giga-voice.db')),
    privacy: {
      storeTranscripts: bool('STORE_TRANSCRIPTS', true),
      retentionDays: num('CALL_RETENTION_DAYS', 30),
    },
    firebase: {
      enabled: bool('FIREBASE_ENABLED', false),
      databaseUrl: str('FIREBASE_DATABASE_URL', ''),
      secret: str('FIREBASE_DB_SECRET', ''),
    },
  };
  return cfg;
}

/** Šta nedostaje da bi sve radilo — prikazuje se u dashboardu i logu. */
export function missingConfig(cfg: GatewayConfig): string[] {
  const missing: string[] = [];
  if (!cfg.gemini.apiKey) missing.push('GEMINI_API_KEY');
  return missing;
}

/** Siguran prikaz konfiguracije (bez tajni) za dashboard/health endpoint. */
export function publicView(cfg: GatewayConfig) {
  return {
    gemini: {
      configured: Boolean(cfg.gemini.apiKey),
      model: cfg.gemini.model,
      voice: cfg.gemini.voice,
      languageCode: cfg.gemini.languageCode || null,
      temperature: cfg.gemini.temperature,
      inputTranscription: cfg.gemini.inputTranscription,
      outputTranscription: cfg.gemini.outputTranscription,
    },
    echoMode: cfg.echoMode,
    ari: { url: cfg.ari.url, app: cfg.ari.app, externalHost: cfg.ari.externalHost },
    audio: cfg.audio,
    catalog: { baseUrl: cfg.catalog.baseUrl, endpoint: cfg.catalog.endpoint, refreshMinutes: cfg.catalog.refreshMinutes },
    privacy: cfg.privacy,
    firebase: {
      enabled: cfg.firebase.enabled,
      databaseUrl: cfg.firebase.databaseUrl,
      configured: Boolean(cfg.firebase.enabled && cfg.firebase.databaseUrl),
    },
    publicBaseUrl: str('GATEWAY_PUBLIC_BASE_URL', `http://127.0.0.1:${cfg.http.port}`),
  };
}
