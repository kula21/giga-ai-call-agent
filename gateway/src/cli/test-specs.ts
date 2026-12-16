/**
 * TEST SPECIFIKACIJA — provjerava da alat za katalog vraća dimenzije, boje,
 * materijal i DOSTUPNOST za svaki proizvod (traži → detalji).
 *
 * Pokretanje: bash scripts/test-specs.sh
 */

import { loadConfig } from '../config/index.ts';
import { Store } from '../store/db.ts';
import { executeTool } from '../gemini/tools.ts';

const cfg = loadConfig();
const store = new Store(cfg.dbPath);
const ctx = {
  store,
  callId: 'test-specs',
  onTransferRequested: () => {},
  countToolCall: () => {},
};

const UPITI = ['pulsar komoda', 'dvokrevetni krevet', 'ugaona garnitura'];

for (const upit of UPITI) {
  const res = (await executeTool('pretrazi_proizvode', { upit, limit: 2 }, ctx as never)) as {
    proizvodi?: Record<string, unknown>[];
  };
  const first = res.proizvodi?.[0];
  console.log(`\n═══ "${upit}" ═══`);
  if (!first) {
    console.log('  nema rezultata');
    continue;
  }
  console.log('  naziv      :', first.naziv);
  console.log('  cijena     :', first.cijena, '->', first.cijena_izgovor);
  console.log('  dostupno   :', first.dostupno);
  console.log('  dimenzije  :', first.dimenzije ?? '(nema)');
  console.log('  boje       :', Array.isArray(first.boje) ? first.boje.join(', ') : '(nema)');
  console.log('  materijal  :', first.materijal ?? '(nema)');
  console.log('  opis       :', String(first.kratki_opis ?? '(nema)').slice(0, 110));
  if (first.varijanti) {
    console.log('  varijante  :', first.varijanti, 'od toga dostupno', first.dostupnih_varijanti);
    console.log('    dostupne :', (first.dostupne_varijante as string[])?.join(' | ') ?? '-');
    console.log('    nema     :', (first.nedostupne_varijante as string[])?.join(' | ') ?? '-');
  }

  const det = (await executeTool('detalji_proizvoda', { identifikator: String(first.handle) }, ctx as never)) as Record<string, unknown>;
  console.log('\n  DETALJI:', det.naziv);
  console.log('    dostupnost :', det.dostupnost_detaljno);
  console.log('    dimenzije  :', det.dimenzije);
  console.log('    boje       :', det.boje);
  console.log('    materijal  :', det.materijal);
  const vs = (det.varijante as Record<string, unknown>[]) ?? [];
  for (const v of vs.slice(0, 5)) {
    console.log(`    • ${v.naziv} | dim=${v.dimenzija ?? '-'} | boja=${v.boja ?? '-'} | ${v.cijena} (${v.cijena_izgovor}) | dostupno=${v.dostupno}`);
  }
  if (vs.length > 5) console.log(`    ... još ${vs.length - 5} varijanti`);
}

store.close();
