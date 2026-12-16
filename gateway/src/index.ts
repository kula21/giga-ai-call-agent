/**
 * GIGA AI VOICE — ulazna tačka gateway-a.
 *
 *  Asterisk (ARI) --> ovaj proces --> Gemini Live --> nazad u poziv
 *
 * Pokretanje:  bash scripts/dev.sh     (preporučeno)
 * ili:         cd gateway && npm start
 */
import { loadConfig, missingConfig } from './config/index.ts';
import { DEFAULT_ASSISTANT, type AssistantSettings } from './config/defaults.ts';
import { logger, setLogLevel } from './util/logger.ts';
import { AriClient } from './ari/client.ts';
import { Store } from './store/db.ts';
import { CallManager } from './calls/CallManager.ts';
import { startHttpServer } from './http/server.ts';
import { scheduleCatalogRefresh, syncCatalog } from './products/gigaCatalog.ts';

const log = logger('boot');
const startedAt = Date.now();

const cfg = loadConfig();
setLogLevel(cfg.logLevel);

log.info('=====================================================');
log.info(' GIGA AI VOICE — SIP Voice AI gateway (Faza 1)');
log.info('=====================================================');
log.info(`Projekat:        ${cfg.projectRoot}`);
log.info(`ARI:             ${cfg.ari.url} (app: ${cfg.ari.app})`);
log.info(`Audio:           SIP ${cfg.audio.sipRate} Hz -> Gemini ${cfg.audio.geminiInRate} Hz, izlaz ${cfg.audio.geminiOutRate} Hz`);
log.info(`Gemini model:    ${cfg.gemini.model} / glas ${cfg.gemini.voice}`);
log.info(`Baza:            ${cfg.dbPath}`);

const missing = missingConfig(cfg);
if (missing.length > 0) {
  log.warn(`NEDOSTAJE KONFIGURACIJA: ${missing.join(', ')}`);
  log.warn('Pozivi će raditi u ECHO režimu (audio se vraća nazad) dok se ne doda Gemini ključ.');
} else if (cfg.echoMode) {
  log.warn('GATEWAY_ECHO_MODE=1 — echo režim je uključen ručno (Gemini se ne koristi).');
}

// ---------------------------------------------------------------- storage ---
const store = new Store(cfg.dbPath);
store.closeStaleCalls();

function getSettings(): AssistantSettings {
  const stored = store.getSettings();
  const merged = { ...DEFAULT_ASSISTANT } as Record<string, string>;
  for (const key of Object.keys(DEFAULT_ASSISTANT)) {
    if (stored[key] !== undefined && stored[key] !== '') merged[key] = stored[key];
  }

  // Ako je prompt u kodu noviji od onog sačuvanog u bazi, koristi novi.
  // (Bez ovoga izmjene prompta u kodu nikad ne bi stupile na snagu.)
  if (stored.promptVersion !== DEFAULT_ASSISTANT.promptVersion) {
    merged.systemPrompt = DEFAULT_ASSISTANT.systemPrompt;
    merged.promptVersion = DEFAULT_ASSISTANT.promptVersion;
    store.setSettings({
      systemPrompt: DEFAULT_ASSISTANT.systemPrompt,
      promptVersion: DEFAULT_ASSISTANT.promptVersion,
    });
    log.info(`System prompt osvježen na verziju ${DEFAULT_ASSISTANT.promptVersion}.`);
  }

  return merged as unknown as AssistantSettings;
}

// ------------------------------------------------------------------- ARI ----
const ari = new AriClient(cfg.ari);
const calls = new CallManager(ari, cfg, store, getSettings);
calls.attach();

let ariWarned = false;
ari.on('state', (state: string) => {
  if (state === 'connected') {
    ariWarned = false;
    log.info('ARI spojen — spremni za pozive.');
  } else if (state === 'disconnected' && !ariWarned) {
    ariWarned = true;
    log.warn('ARI nije spojen. Provjeri da Asterisk radi: bash scripts/ast-start.sh');
  }
});

const ping = await ari.ping();
if (ping.ok) {
  log.info(`Asterisk ${ping.version} — ARI radi.`);
  // Očisti kanale koji su zaostali iz prethodnog rada (drže RTP portove).
  const cleaned = await calls.cleanupStaleMedia();
  if (cleaned > 0) log.info(`Očišćeno ${cleaned} zaostalih media kanala od prethodnog rada.`);
} else {
  log.warn(`Asterisk ARI nije dostupan: ${ping.error}`);
  log.warn('Gateway nastavlja rad i pokušavat će ponovno spajanje.');
}
ari.connectEvents();

// ---------------------------------------------------------------- HTTP -----
const http = await startHttpServer({
  cfg,
  store,
  ari,
  calls,
  getSettings,
  startedAt,
});

// -------------------------------------------------------------- katalog ----
const before = store.catalogStats();
if (before.products === 0) {
  log.info('Lokalni katalog je prazan — preuzimam javnu ponudu giga.ba...');
  void syncCatalog(store, cfg.catalog).then((r) => {
    if (r.ok) log.info(`Katalog spreman: ${r.products} proizvoda (${r.durationMs} ms).`);
    else log.warn(`Katalog nije preuzet: ${r.error}. AI će reći da nema podataka dok se ne sinhronizuje.`);
  });
} else {
  log.info(`Katalog: ${before.products} proizvoda u bazi (zadnja sinhronizacija: ${JSON.stringify(before.lastSync?.finished_at ?? 'nepoznato')}).`);
}
scheduleCatalogRefresh(store, cfg);

if (cfg.privacy.retentionDays > 0) {
  const deleted = store.pruneOldCalls(cfg.privacy.retentionDays);
  if (deleted > 0) log.info(`Obrisano ${deleted} starih testnih poziva (retencija ${cfg.privacy.retentionDays} dana).`);
}

// -------------------------------------------------------------- shutdown ----
let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info(`Gasim gateway (${signal})...`);
  await calls.shutdown();
  ari.disconnect();
  await http.close();
  store.close();
  log.info('Gateway zaustavljen.');
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('uncaughtException', (err) => log.error(`Neuhvaćena greška: ${err.stack ?? err.message}`));
process.on('unhandledRejection', (reason) => log.error(`Neobrađen rejection: ${String(reason)}`));

log.info('Gateway je spreman. Pozovi ekstenziju 600 iz softphone-a.');
