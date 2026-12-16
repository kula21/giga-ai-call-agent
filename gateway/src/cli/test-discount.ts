/**
 * TEST NARUDŽBE — adresa, poštanski broj/grad i količinski popusti (5% / 7% / 10%).
 *
 * Provjerava:
 *   1. Bez adrese  -> narudžba se NE zapisuje i traži se adresa
 *   2. Bez poštanskog, ali sa gradom -> prolazi
 *   3. 2 komada    -> 5%
 *   4. 5 komada    -> 7%
 *   5. 10 komada   -> 10%
 *
 * Pokretanje: bash scripts/test-discount.sh
 */

import { loadConfig } from '../config/index.ts';
import { Store } from '../store/db.ts';
import { executeTool } from '../gemini/tools.ts';

const cfg = loadConfig();
const store = new Store(cfg.dbPath);
const ctx = {
  store,
  callId: 'test-discount',
  onTransferRequested: () => {},
  countToolCall: () => {},
};

const PROIZVOD = 'PULSAR ORMARICI KOMODA POLICE 77 X 40 BEŽ';

async function naruci(kolicina: number, opts: { adresa?: string; pb?: string; grad?: string } = {}) {
  return (await executeTool(
    'zapisi_narudzbu',
    {
      ime: 'Test',
      prezime: 'Popust',
      telefon: '061111222',
      adresa: opts.adresa ?? 'Zmaja od Bosne 12',
      postanski_broj: opts.pb ?? '71000',
      grad: opts.grad ?? '',
      proizvodi: [{ naziv: PROIZVOD, kolicina }],
    },
    ctx as never,
  )) as Record<string, unknown>;
}

console.log('══ 1) BEZ ADRESE (mora odbiti) ══');
const bez = await naruci(1, { adresa: '', pb: '', grad: '' });
console.log('  ok:', bez.ok, '| nedostaje:', bez.nedostaje);

console.log('\n══ 2) BEZ POŠTANSKOG, SA GRADOM (mora proći) ══');
const samoGrad = await naruci(1, { pb: '', grad: 'Sarajevo' });
console.log('  ok:', samoGrad.ok, '| grad:', samoGrad.grad, '| poštanski:', samoGrad.postanski_broj);

for (const kol of [1, 2, 4, 5, 9, 10]) {
  const r = await naruci(kol);
  const popusti = (r.popusti as { popust_procenat: number; popust_km: number }[]) ?? [];
  const pct = popusti[0]?.popust_procenat ?? 0;
  const ocekivano = kol >= 10 ? 10 : kol >= 5 ? 7 : kol >= 2 ? 5 : 0;
  const ok = pct === ocekivano;
  console.log(
    `\n${ok ? '✓' : '✗'} ${String(kol).padStart(2)} kom ${PROIZVOD.slice(0, 22)}… -> popust ${pct}% ` +
      `(očekivano ${ocekivano}%) | prije ${r.ukupno_prije_popusta_km} KM | ušteda ${r.popust_ukupno_km} KM | ` +
      `ukupno ${r.ukupno_km} KM = "${r.ukupno_izgovor}"`,
  );
}

// ── Slučaj iz stvarnog razgovora: 1× NOMAD stolica + 2× SPECTRA ormarić ──
console.log('\n══ ALAT ZA OBRAČUN (mješovita korpa iz tvog poziva) ══');
const kalk = (await executeTool(
  'izracunaj_ukupno',
  {
    proizvodi: [
      { naziv: 'NOMAD SKLOPIVA STOLICA ZA KAMPOVANJE', kolicina: 1 },
      { naziv: 'SPECTRA NOCNI ORMARIC KOMODA TRI LADICE', kolicina: 2 },
    ],
  },
  ctx as never,
)) as Record<string, unknown>;
console.log('  stavke   :', JSON.stringify(kalk.stavke, null, 0));
console.log('  prije    :', kalk.ukupno_prije_popusta_km, 'KM');
console.log('  popusti  :', JSON.stringify(kalk.popusti));
console.log('  UKUPNO   :', kalk.ukupno_km, 'KM =', kalk.ukupno_izgovor);
console.log('  dostava  :', (kalk.dostava as Record<string, unknown>)?.napomena);

const zadnja = store.listOrders(1)[0];
console.log('\nZadnja narudžba u bazi:', {
  ime: zadnja?.ime,
  adresa: zadnja?.adresa,
  postanski: zadnja?.postanski_broj,
  grad: zadnja?.grad,
});

// Očisti test-narudžbe da ne zagađuju dashboard.
const ocisceno = store.deleteTestOrders('Test Popust');
console.log(`Obrisano test-narudžbi: ${ocisceno}`);
store.close();
