/**
 * TOOLS SELF-TEST — provjerava šta će AI asistentica stvarno odgovoriti,
 * bez Gemini ključa. Poziva iste alate koje model poziva tokom razgovora
 * (`pretrazi_proizvode`, `detalji_proizvoda`, `info_dostava`, `info_reklamacije`,
 * `prebaci_na_zaposlenika`) i provjerava da podaci dolaze iz javnog kataloga.
 *
 * Pokretanje: bash scripts/selftest-tools.sh
 */
import { loadConfig } from '../config/index.ts';
import { Store } from '../store/db.ts';
import { executeTool } from '../gemini/tools.ts';
import { logger } from '../util/logger.ts';

const log = logger('selftest-tools');
const cfg = loadConfig();
const store = new Store(cfg.dbPath);

let transfers = 0;
const ctx = {
  store,
  callId: 'selftest',
  onTransferRequested: () => {
    transfers++;
  },
  countToolCall: () => {},
};

let failures = 0;
function check(name: string, condition: boolean, detail: string): void {
  if (condition) log.info(`✅ ${name}`);
  else {
    log.error(`❌ ${name} — ${detail}`);
    failures++;
  }
}

async function main(): Promise<void> {
  const stats = store.catalogStats();
  log.info(`Katalog: ${stats.products} proizvoda, ${stats.categories} kategorija.`);
  if (stats.products === 0) {
    log.error('Katalog je prazan — pokreni: bash scripts/sync-catalog.sh');
    process.exit(1);
  }

  // 1) Pretraga onoga što kupac kaže na telefonu
  const q1 = await executeTool('pretrazi_proizvode', { upit: 'bela komoda' }, ctx);
  const items = (q1.proizvodi as Array<Record<string, unknown>>) ?? [];
  check(
    'pretraga "bela komoda" vraća rezultate iz kataloga',
    items.length > 0,
    JSON.stringify(q1).slice(0, 200),
  );
  if (items.length > 0) {
    log.info(`   primjer: ${items[0].naziv} — ${items[0].cijena} — dostupno: ${items[0].dostupno}`);
    check('rezultat ima link na javnu stranicu', String(items[0].link ?? '').startsWith(cfg.catalog.baseUrl), String(items[0].link));
  }

  // 2) Filter po budžetu (kupac: "nešto do 100 maraka")
  const q2 = await executeTool('pretrazi_proizvode', { upit: 'stolica', max_cijena: 100, limit: 3 }, ctx);
  const cheap = (q2.proizvodi as Array<Record<string, unknown>>) ?? [];
  check('filter max_cijena radi', cheap.length > 0, JSON.stringify(q2).slice(0, 200));
  if (cheap.length > 0) log.info(`   cijene: ${cheap.map((p) => p.cijena).join(', ')}`);

  // 3) Nepostojeći upit — model MORA dobiti jasan "nema", ne izmišljotinu
  const q3 = await executeTool('pretrazi_proizvode', { upit: 'iphone 15 pro max' }, ctx);
  // Model ne smije tvrditi da ima tačan model: ili nema rezultata, ili su jasno označeni kao približni.
  const q3ok = q3.pronadeno === 0 || (q3 as Record<string, unknown>).priblizno === true;
  check(
    'nepostojeći model: nema rezultata ILI su označeni kao približni',
    q3ok,
    JSON.stringify(q3).slice(0, 200),
  );
  log.info(`   poruka modelu: ${String(q3.poruka).slice(0, 90)}…`);

  // 4) Detalji konkretnog proizvoda (po handle-u iz linka)
  const handle = items.length > 0 ? String(items[0].handle) : '';
  if (handle) {
    const d = await executeTool('detalji_proizvoda', { identifikator: handle }, ctx);
    check(`detalji proizvoda (${handle})`, d.pronadeno === true, JSON.stringify(d).slice(0, 200));
    if (d.pronadeno) log.info(`   ${d.naziv} — ${d.cijena}; opis: ${String(d.opis).slice(0, 60)}…`);
  }

  // 5) Dostava i reklamacije (provjereni javni tekstovi)
  const dostava = await executeTool('info_dostava', {}, ctx);
  check('info_dostava vraća činjenice sa izvorom', Array.isArray(dostava.cinjenice) && (dostava.cinjenice as string[]).length > 0, JSON.stringify(dostava).slice(0, 120));
  log.info(`   izvor: ${dostava.izvor} (provjereno ${dostava.provjereno})`);

  const rekl = await executeTool('info_reklamacije', {}, ctx);
  check('info_reklamacije vraća činjenice + kontakt', Array.isArray(rekl.cinjenice) && (rekl.cinjenice as string[]).length > 0, JSON.stringify(rekl).slice(0, 120));

  // 6) Zahtjev za zaposlenika
  const tr = await executeTool('prebaci_na_zaposlenika', { razlog: 'kupac traži čovjeka' }, ctx);
  check('transfer se evidentira (Faza 1 ne prebacuje)', tr.evidentirano === true && transfers === 1, JSON.stringify(tr));

  log.info(failures === 0 ? '✅ SVI ALATI RADE' : `❌ ${failures} provjera nije prošlo`);
  store.close();
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  log.error(`Self-test pao: ${err instanceof Error ? err.stack : String(err)}`);
  process.exit(1);
});
