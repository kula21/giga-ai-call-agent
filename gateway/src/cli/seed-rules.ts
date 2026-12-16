/**
 * Početna pravila za AI asistenticu (samo namještaj, Giga.ba).
 *
 * Pokretanje:
 *   wsl bash -lc "cd /mnt/e/giga-ai-voice && bash scripts/seed-rules.sh"
 *
 * Idempotentno: ako pravilo sa istim nazivom postoji, tekst se osvježi.
 * Administrator ih kasnije mijenja u dashboardu (Pravila).
 */

import { loadConfig } from '../config/index.ts';
import { Store } from '../store/db.ts';
import { generateTriggers } from '../gemini/ruleTriggers.ts';
import { logger } from '../util/logger.ts';

const log = logger('seed-rules');

interface SeedRule {
  title: string;
  triggers: string;
  answer: string;
  priority: number;
  /** true = pravilo važi uvijek, bez okidača (ne generiše ih AI). */
  global?: boolean;
}

const RULES: SeedRule[] = [
  {
    title: 'Nemamo poslovnicu (salon)',
    // okidače generiše AI (vidi main) — čovjek ih ne piše
    triggers: '',
    answer:
      'Poštovani, nemamo salon — prodaja ide preko web shopa uz dostavu. Zbog toga Vam sve detalje ' +
      '(dimenzije, materijal, boju) šaljemo u poruci, a proizvode dostavljamo kurirskom službom na Vašu adresu. ' +
      'Srdačan pozdrav, GIGA tim.',
    priority: 10,
  },
  {
    title: 'Primanje narudžbe telefonom',
    global: true,
    triggers: '',
    answer:
      'Kada kupac želi naručiti, podatke uzimaš STROGO po redu, jedan po jedan: 1) ime, 2) prezime, 3) broj telefona. ' +
      'Nikad ne traži dva podatka u istoj rečenici. ' +
      'Slušaj pažljivo i zapiši TAČNO kako kupac kaže — imena i prezimena ne ispravljaj, ne prevodi i ne skraćuj. ' +
      'Ako nisi sigurno šta je rekao, pitaj: "Možete li mi ponoviti?" ' +
      'Broj telefona ponovi cifru po cifru i traži potvrdu prije nego narudžbu zapišeš. ' +
      'Kada imaš sva tri podatka i proizvode, pozovi alat zapisi_narudzbu. Zatim ponovi kupcu šta je naručio i reci da će ga ' +
      'kontaktirati radi potvrde. ' +
      'Ako kupac sam kaže sve odjednom, prihvati to, ali ipak ponovi podatke da provjeriš. ' +
      'Napomenu koristi samo ako kupac sam nešto doda (boja, adresa, željeni termin).',
    priority: 30,
  },
  {
    title: 'Dostupnost — čitaj tačno kako piše',
    // Prazno = pravilo važi uvijek (bez okidača).
    global: true,
    triggers: '',
    answer:
      'Dostupnost prenosiš isključivo onako kako piše u podacima iz baze proizvoda — nikad je ne mijenjaš, ' +
      'ne zaokružuješ i ne pretpostavljaš. ' +
      'Ako u podacima piše da proizvod NIJE dostupan, reci: "Taj model trenutno nemamo na stanju." ' +
      'Ako proizvod uopšte nije u ponudi, reci: "To trenutno nemamo u ponudi." ' +
      'Nikada ne reci da nešto imamo ako podaci ne kažu da je dostupno, i ne izmišljaj cijenu. ' +
      'Proizvod koji nije dostupan NE nabrajaj kao opciju i ne nudi ga kao rješenje. ' +
      'Ako kupac traži nešto čega nema, kratko reci da nemamo na stanju i pitaj treba li pomoć oko nečeg drugog, ' +
      'bez nabrajanja zamjena.',
    priority: 20,
  },
  {
    title: 'Adresa i poštanski broj (obavezno u narudžbi)',
    global: true,
    triggers: '',
    answer:
      'Za dostavu su OBAVEZNI adresa i poštanski broj. ' +
      'Kada dođeš do tog dijela narudžbe, prvo traži ADRESU: ulicu i broj. Zatim traži POŠTANSKI BROJ. ' +
      'Ako kupac kaže da ne zna poštanski broj, NE insistiraj — pitaj ga samo za NAZIV GRADA i to zapiši. ' +
      'Nikad ne izmišljaj poštanski broj. Ako kupac ne zna ni grad, pitaj za mjesto u kojem stanuje. ' +
      'U narudžbu upiši tačno ono što je kupac rekao: ulica i broj kako ih je izgovorio, poštanski broj ili grad. ' +
      'Tek kada imaš ime, prezime, telefon, adresu i (poštanski broj ili grad), možeš zapisati narudžbu.',
    priority: 35,
  },
  {
    title: 'Količinski popust (2-4 = 5%, 5-9 = 7%, 10+ = 10%)',
    global: true,
    triggers: '',
    answer:
      'Postoji popust na količinu, samo za ISTI artikal u istoj boji i istim dimenzijama: ' +
      '2 do 4 komada — 5 posto, 5 do 9 komada — 7 posto, 10 ili više komada — 10 posto. ' +
      'Ništa preko toga ne postoji i ne smiješ obećati veći popust. ' +
      'Kada kupac naručuje više komada istog artikla, sam ponudi popust i reci tačan procenat. ' +
      'Kada kupac pita UKUPNU CIJENU, prvo pozovi alat izračunaj_ukupno i prenesi njegove brojeve — nikad ne računaj ' +
      'u glavi i nikad sam ne oduzimaj popust. Ukupan iznos i uštedu za narudžbu uzmi iz alata zapisi_narudzbu ' +
      '(polja popusti, popust_ukupno_izgovor, ukupno_izgovor) i izgovori ih riječima. ' +
      'Popust se ne sabira sa drugim popustima.',
    priority: 40,
  },
  {
    title: 'Dostava — minimalno 10 KM, obračun po težini (privremeno)',
    global: true,
    triggers: '',
    answer:
      'Kada kupac pita za dostavu, reci ljubazno i kratko: dostava je minimalno deset maraka, a konačan iznos ' +
      'dostave zavisi od težine pošiljke — što je pošiljka lakša, dostava je bliža tom minimumu od deset maraka. ' +
      'Dodaj da je za tačan iznos dostave najbolje da se javi naš operater, jer se trošak obračunava po težini ' +
      'konkretne pošiljke. ' +
      'Nikada ne reci da je dostava besplatna. Nikada ne tvrdi tačan iznos dostave po komadu, osim minimuma od deset maraka. ' +
      'Ako kupac pita "koliko ukupno sa dostavom", izračunaj proizvode alatom, a za dostavu reci: minimum deset maraka, ' +
      'konačan iznos potvrđuje operater. ' +
      'Primjer: "Dostava je minimalno deset maraka, a tačan iznos zavisi od težine pošiljke — najbolje da Vas naš ' +
      'operater kontaktira i potvrdi trošak dostave."',
    priority: 25,
  },
  {
    title: 'Zahvala na lijepim riječima',
    triggers: '',
    answer:
      'Poštovani, hvala Vam na lijepim riječima — mnogo nam znače. Ako Vam zatreba još nešto iz naše ponude, tu smo. ' +
      'Srdačan pozdrav, GIGA tim.',
    priority: 5,
  },
];

async function main(): Promise<void> {
  const cfg = loadConfig();
  const store = new Store(cfg.dbPath);
  const existing = store.listRules(false);

  for (const rule of RULES) {
    if (!rule.triggers && !rule.global && cfg.gemini.apiKey) {
      rule.triggers = await generateTriggers({ title: rule.title, answer: rule.answer }, cfg.gemini.apiKey);
    }
    const found = existing.find((r) => r.title === rule.title);
    if (found) {
      store.updateRule(found.id, rule);
      log.info(`Osvježeno pravilo #${found.id}: ${rule.title}`);
    } else {
      const created = store.createRule(rule);
      log.info(`Dodano pravilo #${created.id}: ${rule.title}`);
    }
  }

  const all = store.listRules(false);
  log.info(`Ukupno pravila: ${all.length} (uključenih: ${all.filter((r) => r.enabled).length})`);
  store.close();
}

await main();
