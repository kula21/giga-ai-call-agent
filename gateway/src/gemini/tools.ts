/**
 * Alati (function calling) koje AI asistentica smije koristiti.
 *
 * Pravilo: svaki alat vraća SAMO podatke iz lokalnog kataloga (koji je kopija
 * javnog giga.ba) ili iz data/knowledge.json (provjereni javni tekstovi).
 * Nijedan alat ne mijenja stanje i ne pristupa internim sistemima.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, PROJECT_ROOT } from '../config/index.ts';
import { razumijNamjeru, type Namjera } from './intent.ts';
import type { Store } from '../store/db.ts';
import { formatPrice } from '../products/gigaCatalog.ts';
import { logger } from '../util/logger.ts';
import { cijenaRijecima, dimenzijeRijecima, izvuciBrojeve, brojeviIzNaslova } from '../util/brojevi.ts';
import { obracunaj, type Stavka } from '../products/pricing.ts';
import {
  clanoviPorodice,
  filtriraj,
  fold,
  istaPorodica,
  normalizuj,
  ocjena,
  porodica,
  porodice,
  varijante,
} from '../products/relevance.ts';

/**
 * PAMĆENJE TOKA RAZGOVORA po pozivu.
 *
 * Kupac tokom razgovora kaže „a u crnoj?", „koliko komada?", „a jeftinije?" —
 * takav upit nema naziv artikla, pa ga bez ovoga alat ne može razumjeti.
 */
const ZADNJI_KONTEKST = new Map<string, { upit: string; naslovi: string[] }>();

/** Vrste proizvoda koje razumijevanje smije da vrati (ljudski nazivi). */
const VRSTE_PROIZVODA = [
  'stolica',
  'stol',
  'ormar',
  'komoda',
  'nocni ormaric',
  'krevet',
  'polica',
  'tepih',
  'fotelja',
  'klupa',
  'tabure',
  'cipelar',
  'ogledalo',
  'rasvjeta',
  'jelka',
  'traka za trcanje',
  'bastenska garnitura',
  'madrac',
  'barska stolica',
  'konferencijska stolica',
  'gaming stolica',
  'tv komoda',
];

/** Konfiguracija se čita jednom (env se ne mijenja u toku rada). */
let kesKonfiguracija: ReturnType<typeof loadConfig> | null = null;
function konfiguracija(): ReturnType<typeof loadConfig> | null {
  if (kesKonfiguracija) return kesKonfiguracija;
  try {
    kesKonfiguracija = loadConfig();
    return kesKonfiguracija;
  } catch {
    return null;
  }
}

/** Korijeni naziva boja — za prepoznavanje „u crnoj", „bijelu"... */
const KORIJENI_BOJA = ['crn', 'bijel', 'bel', 'siv', 'smed', 'plav', 'zelen', 'crven', 'zut', 'roza', 'bez', 'krem', 'zlat', 'srebr'];

/** Riječi koje NISU naziv artikla — boja, količina, cijena, pokazne zamjenice. */
const SVE_OSOBINE =
  /^(u|a|i|li|je|jos|još|ima|imate|koliko|kom|komad|komada|crn|crna|crne|crnoj|bijel|bijela|bijele|bijeloj|siv|siva|sive|sivoj|smed|smedj|smeđ|smeđa|smeđe|plav|plava|plave|zelen|zelena|zelene|crven|crvena|crvene|zut|žut|žuta|roza|bez|bež|krem|zlatn|zlatna|srebrn|srebrna|jeftin|jeftinije|jeftinija|skuplj|skuplje|skuplja|cijena|cijenu|cijene|popust|dostupno|dostupna|dostupne|drugi|druga|drugo|drugom|isti|ista|isto|taj|ta|to|onaj|ona|ono|veci|veći|veca|veća|manji|manja|manje|velicina|veličina|opcija|model|tajmodel)$/;

/** Riječi upita bez kratkih riječi i bez brojeva. */
function rijeciUpitaBezBrojeva(q: string): string[] {
  return q
    .toLowerCase()
    .replace(/[^a-z0-9čćžšđ\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !/^\d+$/.test(t));
}

interface VariantInfo {
  naziv: string;
  sku: string | null;
  cijena: number | null;
  dostupno: number;
  dimenzija: string | null;
  boja: string | null;
  opcije: string[];
}

/** Sigurno parsiranje JSON kolone sa varijantama. */
function parseVariants(raw: string | null | undefined): VariantInfo[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as VariantInfo[]) : [];
  } catch {
    return [];
  }
}

/** Izvuče materijal i boju iz opisa, da AI ima "specifikacije" i kad ih nema u varijantama. */
const MATERIJALI = [
  'iverica',
  'iveral',
  'mdf',
  'medijapan',
  'ratan',
  'masivno drvo',
  'drvo',
  'metal',
  'čelik',
  'staklo',
  'ogledalo',
  'koža',
  'eko koža',
  'tekstil',
  'štof',
  'plastika',
  'poliesterska smola',
  'keramika',
  'mramor',
  'granit',
  'aluminij',
  'inoks',
  'tkanina',
  'velur',
  'hrom',
  'lesonit',
  'iverne ploče',
  'spužva',
  'poliuretanska',
  'reciklirano drvo',
  'orahov furnir',
  'hrastov furnir',
];

function nadjiMaterijal(...tekstovi: (string | null | undefined)[]): string[] {
  const low = tekstovi.filter(Boolean).join(' ').toLowerCase();
  if (!low) return [];
  return [...new Set(MATERIJALI.filter((m) => low.includes(m)))];
}

/** Boje iz naziva i opisa: "TAPLEY SOFA SIVA" -> ["siva"]; "KOMODA BIJELA" -> ["bijela"] */
const BOJE: { kanon: string; re: RegExp }[] = [
  { kanon: 'bijela', re: /\bbijel\w*/i },
  { kanon: 'crna', re: /\bcrn\w*/i },
  { kanon: 'siva', re: /\bsiv\w*/i },
  { kanon: 'smeđa', re: /\bsme[dđ]\w*/i },
  { kanon: 'bež', re: /\bbe[žz]\b/i },
  { kanon: 'krem', re: /\bkrem\w*/i },
  { kanon: 'bordo', re: /\bbordo\b/i },
  { kanon: 'plava', re: /\bplav\w*/i },
  { kanon: 'zelena', re: /\bzelen\w*/i },
  { kanon: 'crvena', re: /\bcrven\w*/i },
  { kanon: 'žuta', re: /\b[žz]ut\w*/i },
  { kanon: 'zlatna', re: /\bzlat\w*/i },
  { kanon: 'srebrna', re: /\bsreb\w*/i },
  { kanon: 'roza', re: /\broza\b|\broze\b/i },
  { kanon: 'ljubičasta', re: /\bljubi[čc]ast\w*/i },
  { kanon: 'narandžasta', re: /\bnarand[žz]ast\w*/i },
  { kanon: 'tirkizna', re: /\btirkiz\w*/i },
  { kanon: 'braon', re: /\bbraon\w*/i },
  { kanon: 'antracit', re: /\bantracit\w*/i },
  { kanon: 'orah', re: /\borah\w*|\borahova\b/i },
  { kanon: 'hrast', re: /\bhrast\w*/i },
];

function nadjiBoje(...tekstovi: (string | null | undefined)[]): string[] {
  const text = tekstovi.filter(Boolean).join(' ');
  if (!text) return [];
  return [...new Set(BOJE.filter((b) => b.re.test(text)).map((b) => b.kanon))];
}

/**
 * SVE BOJE ISTOG MODELA — giga.ba drži svaku boju kao ZASEBAN proizvod
 * (npr. „SPECTRA NOĆNI ORMARIĆ ... BIJELI" i „... BEŽ"), pa jedan proizvod
 * ima samo jednu boju. Kupac pita „koje boje imate" — tada moramo naći braću.
 */
function nadjiBojeSrodnih(
  store: { searchProducts: (p: { query: string; limit?: number }) => Array<{ title: string; available: number }> },
  naslov: string,
): Array<{ boja: string; dostupno: boolean }> {
  const osnova = naslov
    .split(/\s+/)
    .filter((w) => !BOJE.some((b) => b.re.test(w)))
    .filter((w) => w.length >= 3)
    .slice(0, 3)
    .join(' ');
  if (!osnova) return [];

  const tipOsnove = porodica(naslov)?.naziv ?? null;
  const out: Array<{ boja: string; dostupno: boolean }> = [];
  for (const r of store.searchProducts({ query: osnova, limit: 40 })) {
    // SETOVI i druga vrsta ne smiju davati boje: „SET ... + COMFORT stolica CRNA-PLAVA"
    // je dao plavu boju stolu koji nikad nije bio plav (19.12.2026).
    if (/^set\b/i.test(r.title)) continue;
    if (tipOsnove && porodica(r.title)?.naziv !== tipOsnove) continue;
    const boje = nadjiBoje(r.title);
    for (const b of boje) {
      if (!out.some((x) => x.boja === b)) out.push({ boja: b, dostupno: r.available === 1 });
    }
  }
  return out;
}

const log = logger('tools');

/**
 * ARTIKLI KOJE JE KUPAC VIDIO U OVOM POZIVU (po callId).
 *
 * Zašto: kad kupac traži ukupno za DVA artikla, jedna pretraga vidi samo jedan od
 * njih, pa bi iznos bio djelimičan. Ovako obračun uzima sve što je već viđeno.
 */
const VIDJENI = new Map<string, Map<string, { title: string; price: number | null; handle: string }>>();

function zapamtiArtikle(
  callId: string | undefined,
  rows: Array<{ title: string; price: number | null; handle: string }>,
): void {
  if (!callId) return;
  if (VIDJENI.size > 50) VIDJENI.clear();
  let m = VIDJENI.get(callId);
  if (!m) {
    m = new Map();
    VIDJENI.set(callId, m);
  }
  for (const r of rows.slice(0, 20)) if (!m.has(r.handle)) m.set(r.handle, r);
}

/**
 * ISPRAVI POGREŠNO PREPOZNAT BREND.
 *
 * Zašto: govor pretvori „NAELIS" u „nalis", „nealis", „naelis". Ako brend
 * ne prepoznamo, kupac dobije potpuno drugi artikal. Ovdje se riječ iz upita
 * poredi sa stvarnim brendovima iz kataloga i zamijeni najbližim.
 */
function rastojanje(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const d: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = d[0]!;
    d[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = d[j]!;
      d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return d[n]!;
}

/**
 * CIJENA IZ KUPČEVE REČENICE — „iznosi 60 maraka", „do sto maraka", „po pedeset".
 *
 * Vraća null ako kupac nije rekao cijenu. Brojevi izgovoreni riječima se
 * pretvaraju preko izvuciBrojeve („šezdeset" -> 60).
 */
function cijenaIzRecenice(
  tekst: string,
): { vrsta: 'do' | 'tacno' | 'raspon'; vrijednost: number; do?: number } | null {
  const t = fold(String(tekst ?? ''));
  if (!t || t.length < 3) return null;
  const izgovoreno = /\b(mara|marak|maraka|marke|km)\b/.test(t);
  // 0) RASPON samo kad kupac IZRIČITO kaže „od 50 do 100"
  const raspon = t.match(/od\s*(\d{2,5})\s*do\s*(\d{2,5})/);
  if (raspon) {
    const a = Number(raspon[1]);
    const b = Number(raspon[2]);
    return { vrsta: 'raspon', vrijednost: Math.min(a, b), do: Math.max(a, b) };
  }
  // 1) TAČNO: „tačno 50 maraka", „baš 50", „točno pedeset"
  const basMatch = t.match(/(?:tacno|točno|tocno|bas|baš|upravo)\s*(\d{2,5})/);
  if (basMatch) return { vrsta: 'tacno', vrijednost: Number(basMatch[1]) };
  // 2) BUDŽET samo sa IZRIČITOM riječi: „ispod 100", „najviše 150".
  const doMatch = t.match(/(?:ispod|manje od|najvise|najviše|budzet od|budžet od)\s*(\d{2,5})/);
  if (doMatch) return { vrsta: 'do', vrijednost: Number(doMatch[1]) };
  // „od 75", „do 75" — kupci tako kažu TAČNU cijenu (20.12.2026).
  const odDo = t.match(/(?:od|do)\s*(\d{2,5})/);
  if (odDo) return { vrsta: 'tacno', vrijednost: Number(odDo[1]) };
  // 2) „60 maraka", „po 60 km", „iznosi 60 maraka", „za 60"
  const tacno = t.match(/(?:po|za|iznosi|kosta|kosta|kostaju|cijena je|cijena)\s*(\d{2,5})/);
  if (tacno) return { vrsta: 'tacno', vrijednost: Number(tacno[1]) };
  const uzValutu = t.match(/(\d{2,5})\s*(?:km|maraka|marke|marak|maraka)/);
  if (uzValutu) return { vrsta: 'tacno', vrijednost: Number(uzValutu[1]) };
  // 2b) SAM BROJ bez valute: „noćni ormarić 40" — ako nije dimenzija ni količina.
  const sam = t.match(/(?:^|\s)(\d{2,4})(?:\s|$)/);
  if (sam) {
    const n = Number(sam[1]);
    const okolina = t.slice(Math.max(0, (sam.index ?? 0) - 8), (sam.index ?? 0) + 12);
    const dimenzija = /(cm|x|puta|metar|metra|m\b|mm|ladic|komad|kom\b|inc)/.test(okolina);
    if (!dimenzija && n >= 20 && n <= 3000) return { vrsta: 'tacno', vrijednost: n };
  }
  // 3) broj izgovoren riječima uz riječ o novcu
  if (izgovoreno) {
    const brojevi = izvuciBrojevi(t).filter((n) => n >= 20 && n <= 5000);
    if (brojevi.length === 1) return { vrsta: 'do', vrijednost: brojevi[0]! };
  }
  return null;
}

const BRENDOVI_CACHE = new Map<string, { lista: string[]; at: number }>();

const najboljiKandidatDuzina = (b: string): number => b.length;

function ispraviBrendove(
  store: { brands: () => string[]; brandMatches?: (brend: string, drugi: string[]) => number },
  upit: string,
): { upit: string; ispravke: Array<{ od: string; na: string }> } {
  const kljuc = 'b';
  const kes = BRENDOVI_CACHE.get(kljuc);
  const lista =
    kes && Date.now() - kes.at < 10 * 60 * 1000 ? kes.lista : (() => {
      const l = store.brands();
      BRENDOVI_CACHE.set(kljuc, { lista: l, at: Date.now() });
      return l;
    })();
  const ispravke: Array<{ od: string; na: string }> = [];
  const rijeci = upit.split(/\s+/).filter(Boolean);
  const izlaz = rijeci.map((r) => {
    const veliko = r.toUpperCase();
    if (r.length < 4 || lista.includes(veliko) || /^\d+$/.test(r)) return r;
    // NIKAD ne „ispravljaj" opšte riječi (jelka, ormar, komoda...) u brend —
    // „jelka" je blizu „JALSA" i tako je pretraga vraćala stolice umjesto jelki.
    if (porodica(r) !== null) return r;
    // Isto važi za BOJE i osobine: „crnoj" je blizu brendu „CRONOS" i pretraga
    // bi vratila nadstrešnicu umjesto crne stolice (20.12.2026).
    if (SVE_OSOBINE.test(r.toLowerCase())) return r;
    // Ostale riječi upita — po njima biramo između dva jednako bliska brenda.
    const ostaleRijeci = rijeci.filter((x) => x !== r);
    let najbolji: { brend: string; d: number; m: number } | null = null;
    for (const b of lista) {
      if (Math.abs(b.length - veliko.length) > 2) continue;
      const d = rastojanje(veliko, b);
      // Duži brendovi: 2 slova razlike. Kratki (4–5): 2 samo ako se razlikuju
      // prvo ili zadnje slovo — klasična greška govora („codul" -> KODU, „uniq" -> UNIQ).
      const duzina = najboljiKandidatDuzina(b);
      const rub = veliko[0] !== b[0] || veliko[veliko.length - 1] !== b[b.length - 1];
      const dozvoljeno = duzina >= 6 ? 2 : rub ? 2 : 1;
      if (d > dozvoljeno) continue;
      // Kandidat koji ima proizvode sa ostalim riječima upita je bolji izbor.
      const m = store.brandMatches ? store.brandMatches(b, ostaleRijeci) : 0;
      if (!najbolji || d < najbolji.d || (d === najbolji.d && m > najbolji.m)) {
        najbolji = { brend: b, d, m };
      }
    }
    if (najbolji) {
      ispravke.push({ od: r, na: najbolji.brend });
      return najbolji.brend;
    }
    return r;
  });
  return { upit: izlaz.join(' '), ispravke };
}

/**
 * SLIČNI NAZIVI U REZULTATIMA — brana od miješanja (CHADO / CHAHO).
 *
 * Ako su u rezultatima dva različita proizvoda čiji se nazivi razlikuju za jedno
 * slovo, model ne smije sam odabrati — mora pitati kupca koji od njih traži.
 */
function nadjiSlicneNazive(rows: Array<{ title: string }>): Array<{ a: string; b: string }> {
  // Gledamo samo BRENDOVE (prva riječ naziva). Ranije se poredila svaka riječ,
  // pa su „LADICA" i „LADICE" (ista stvar, drugi padež) tražili potvrdu kupca.
  const brend = (naslov: string): string => {
    for (const w of naslov.match(/[A-Za-zČĆŽŠĐčćžšđ]{3,}/g) ?? []) {
      const f = fold(w).toUpperCase();
      if (f === 'SET') continue; // „SET CHAHO ..." -> brend je CHAHO
      if (porodica(w) !== null) continue; // preskoči „STOLICA", „STO"...
      if (KORIJENI_BOJA.some((b) => fold(w).startsWith(b))) continue;
      return f;
    }
    return '';
  };
  const brendovi = rows.map((r) => brend(r.title));
  const parovi: Array<{ a: string; b: string }> = [];
  for (let i = 0; i < brendovi.length; i++) {
    for (let j = i + 1; j < brendovi.length; j++) {
      const a = brendovi[i]!;
      const b = brendovi[j]!;
      if (!a || !b || a === b) continue;
      if (Math.abs(a.length - b.length) > 1) continue;
      if (rastojanje(a, b) > 1) continue;
      if (parovi.some((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a))) continue;
      parovi.push({ a, b });
    }
  }
  return parovi.slice(0, 2);
}

/**
 * BRENOVI KOJI SE RAZLIKUJU JEDNO SLOVO — iz samog upita.
 *
 * Zašto: kupac kaže „chado" a u katalogu postoje CHADO i CHAHO. Ako oba
 * odgovaraju onome što je rekao (razlika jedno slovo), agent MORA pitati.
 */
function bliznaciBrendova(
  store: { brands: () => string[] },
  rijeci: string[],
): Array<{ a: string; b: string }> {
  const brendovi = store.brands();
  const parovi: Array<{ a: string; b: string }> = [];
  for (const r of rijeci) {
    if (r.length < 4) continue;
    const v = fold(r).toUpperCase();
    const blizu = brendovi.filter((b) => {
      const bf = fold(b).toUpperCase();
      if (Math.abs(bf.length - v.length) > 1) return false;
      return bf === v || rastojanje(bf, v) <= 1;
    });
    for (let i = 0; i < blizu.length; i++) {
      for (let j = i + 1; j < blizu.length; j++) {
        const a = blizu[i]!;
        const b = blizu[j]!;
        if (a === b) continue;
        if (parovi.some((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a))) continue;
        parovi.push({ a, b });
      }
    }
  }
  return parovi.slice(0, 2);
}

/**
 * SETOVI UZ ARTIKAL — ako proizvod postoji i u setu, kupcu to treba ponuditi.
 * npr. „FURY GAMING STOLICA" ima „SET FURY STOLICA + CHADO GAMING STOL".
 */
function nadjiSetove(
  store: {
    searchProducts: (p: { query: string; limit?: number }) => Array<{
      title: string;
      price: number | null;
      available: number;
      handle: string;
    }>;
  },
  naslov: string,
): Array<{ naziv: string; cijena: string; cijena_izgovor: string; dostupno: string }> {
  const brend = naslov.trim().split(/\s+/)[0] ?? '';
  if (brend.length < 3) return [];
  const out: Array<{ naziv: string; cijena: string; cijena_izgovor: string; dostupno: string }> = [];
  for (const r of store.searchProducts({ query: `SET ${brend}`, limit: 24 })) {
    if (!/^set\b/i.test(r.title)) continue;
    if (!fold(r.title).includes(fold(brend))) continue;
    if (out.some((x) => x.naziv === r.title)) continue;
    out.push({
      naziv: r.title,
      cijena: formatPrice(r.price, 'BAM'),
      cijena_izgovor: cijenaRijecima(r.price),
      dostupno: r.available === 1 ? 'da' : 'nije na stanju',
    });
    if (out.length >= 2) break;
  }
  return out;
}

/** Cifre kako se izgovaraju (za broj telefona). */
const DESETICE_RIJECI: Record<string, number> = {
  dvadeset: 20, trideset: 30, cetrdeset: 40, cetrdesetpet: 45, pedeset: 50,
  sezdeset: 60, sedamdeset: 70, osamdeset: 80, devedeset: 90,
};
const STOTINE_RIJECI: Record<string, number> = {
  sto: 100, stotinu: 100, dvjesto: 200, tristo: 300, cetiristo: 400,
  petsto: 500, seststo: 600, sedamsto: 700, osamsto: 800, devetsto: 900,
};

const CIFRE_RIJECI: Record<string, string> = {
  nula: '0', нула: '0', jedan: '1', jedna: '1', jednu: '1', dva: '2', dvije: '2', dve: '2',
  tri: '3', cetiri: '4', četiri: '4', pet: '5', sest: '6', šest: '6', sedam: '7',
  osam: '8', devet: '9', deset: '10',
};

/**
 * Izvuci broj telefona iz kupčeve rečenice.
 * „nula šest jedan, sto dvadeset tri, četiri pet šest" -> "061123456"
 */
function telefonIzRecenice(tekst: string): string {
  const t = tekst.toLowerCase();

  // 1) Broj napisan ciframa: „061 123 456" ili „061123456"
  const cifreTekst = (t.match(/\d/g) ?? []).join('');
  if (cifreTekst.length >= 6) return cifreTekst.slice(0, 12);

  // 2) Broj izgovoren riječima — čita se CIFRA PO CIFRA, kako se diktira telefon:
  //    „nula šest jedan, sto dvadeset tri, četiri pedeset šest" -> 061 123 456
  //    (sto = 1, dvadeset = 2, tri = 3 — pozicije stotice/desetice/jedinice)
  const rijeci = t.replace(/[^a-zčćžšđ\s]/g, ' ').split(/\s+/).filter(Boolean);
  const cifre: string[] = [];
  for (const r of rijeci) {
    if (CIFRE_RIJECI[r]) {
      cifre.push(...CIFRE_RIJECI[r].split(''));
      continue;
    }
    const des = DESETICE_RIJECI[r]; // dvadeset -> 20 (uzimamo prvu cifru: 2)
    if (des !== undefined) {
      cifre.push(String(des)[0]);
      continue;
    }
    const stot = STOTINE_RIJECI[r]; // sto -> 100 (prva cifra: 1)
    if (stot !== undefined) {
      cifre.push(String(stot)[0]);
    }
  }
  return cifre.join('').slice(0, 12);
}

/**
 * NAĐI PROIZVOD PO NAZIVU — tolerantno.
 *
 * Zašto: tačno ime iz razgovora često ne prolazi FTS („GORM ORMAR 140X220CM"
 * nije isto što i tokeni u indeksu), pa je cijena ostajala prazna i ukupno 0 KM.
 */
function nadjiPoNazivu(
  store: {
    getProduct: (q: { title: string }) => { title: string; price: number | null; handle: string; available: number } | null;
    searchProducts: (p: { query: string; limit?: number }) => Array<{ title: string; price: number | null; handle: string; available: number }>;
    searchByDimensions: (n: number[], p: string[], l?: number) => Array<{ title: string; price: number | null; handle: string; available: number }>;
  },
  naziv: string,
): { title: string; price: number | null; handle: string; available: number } | null {
  const pokusaji: Array<() => ReturnType<typeof store.searchProducts>[number] | null> = [
    () => store.getProduct({ title: naziv }),
    () => store.searchProducts({ query: naziv, limit: 1 })[0] ?? null,
    () => {
      const mjere = brojeviIzNaslova(naziv);
      return mjere.length ? (store.searchByDimensions(mjere, [], 1)[0] ?? null) : null;
    },
    () => {
      const kratko = naziv.split(/\s+/).slice(0, 2).join(' ');
      return kratko ? (store.searchProducts({ query: kratko, limit: 1 })[0] ?? null) : null;
    },
  ];
  for (const p of pokusaji) {
    try {
      const r = p();
      if (r) return r;
    } catch {
      /* probaj sljedeći način */
    }
  }
  return null;
}

/** Brojevi kako se izgovaraju u razgovoru. */
const KOLICINE: Record<string, number> = {
  jedan: 1, jednu: 1, jedna: 1, jedno: 1, 1: 1,
  dva: 2, dvije: 2, dve: 2, dvaju: 2, 2: 2,
  tri: 3, troje: 3, 3: 3,
  cetiri: 4, cetri: 4, 4: 4,
  pet: 5, 5: 5,
  sest: 6, 6: 6,
  sedam: 7, 7: 7,
  osam: 8, 8: 8,
  devet: 9, 9: 9,
  deset: 10, 10: 10,
};

/**
 * OBRAČUN IZ KUPČEVE REČENICE — server pronalazi „dvije SPECTRA" i slično.
 *
 * Zašto: model je znao preskočiti alat za obračun kad kupac u istoj rečenici
 * traži i artikle i ukupno. Tada je ili ćutao ili pogrešno sabirao. Ovako tačan
 * iznos postoji i prije nego što model odluči šta će pozvati.
 */
function obracunajIzRecenice(
  recenica: string,
  rows: Array<{ title: string; price: number | null; handle: string }>,
  callId?: string,
): { ukupno_km: number; popust_ukupno_km: number; stavke: string[] } | null {
  if (!recenica.trim()) return null;
  // Kandidati: rezultati ove pretrage + sve što je kupac već vidio u pozivu.
  const svi = new Map<string, { title: string; price: number | null; handle: string }>();
  for (const r of rows) svi.set(r.handle, r);
  for (const r of VIDJENI.get(callId ?? '')?.values() ?? []) svi.set(r.handle, r);
  const kandidati = [...svi.values()];
  if (kandidati.length === 0) return null;
  const rijeci = recenica
    .toLowerCase()
    .replace(/[^a-z0-9čćžšđ\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const stavke: Stavka[] = [];
  // Koliko je količina kupac pomenuo i koliko smo uspjeli da povežemo sa artiklom.
  // Ako ne povežemo SVE, ne vraćamo ukupno — djelimičan iznos je gori od nikakvog.
  let pomenutih = 0;
  let povezanih = 0;
  for (let i = 0; i < rijeci.length; i++) {
    const kol = KOLICINE[rijeci[i]!];
    if (kol === undefined) continue;
    // Uzmi samo prve 2 riječi poslije broja: tako „dvije SPECTRA" pogađa ormarić,
    // a „tri ladice" (detalj, ne količina) ne uhvati pogrešan artikal.
    const opis = rijeci.slice(i + 1, i + 3).join(' ');
    if (!opis) continue;
    let najbolji: { r: (typeof rows)[number]; score: number } | null = null;
    // Prvo 2 riječi (tačnije), pa 3 ako ništa ne prođe („nocne" vs „nocni").
    for (const sirina of [3, 4]) {
      const opis2 = rijeci.slice(i + 1, i + sirina).join(' ');
      for (const r of kandidati) {
        const o = ocjena(opis2, r.title, null);
        if (o.matched.length > 0 && (!najbolji || o.score > najbolji.score)) {
          najbolji = { r, score: o.score };
        }
      }
      if (najbolji) break;
    }
    // Broj bez artikla iza sebe je detalj („tri ladice"), ne količina — preskačemo ga.
    if (!najbolji || (najbolji.r.price ?? null) === null) continue;
    if (stavke.some((s) => s.kljuc === najbolji!.r.handle)) continue;
    pomenutih++;
    povezanih++;
    stavke.push({
      naziv: najbolji.r.title,
      kolicina: Math.max(1, kol),
      cijena: najbolji.r.price,
      kljuc: najbolji.r.handle,
    });
  }
  // Ukupno samo ako su SVE pomenute količine povezane sa artiklima (nema djelimičnog iznosa).
  if (stavke.length === 0 || povezanih !== pomenutih) return null;
  const o = obracunaj(stavke);
  return {
    ukupno_km: o.ukupno_km,
    popust_ukupno_km: o.popust_ukupno_km,
    stavke: stavke.map((s) => `${s.kolicina} x ${s.naziv}`),
  };
}

/**
 * IZVUCI SPECIFIKACIJE iz opisa proizvoda.
 *
 * Zašto: kupac pita „koje su dimenzije, dubina, širina, visina" i „koji materijal",
 * a odgovor je često samo u tekstu opisa („Dimenzije: 32x48 cm, Materijal: MDF").
 * Ovako model dobije strukturirane podatke umjesto da ih traži u rečenici.
 */
function izvuciSpecifikacije(opis: string, naslov: string): Record<string, string> {
  const tekst = `${naslov}\n${opis}`;
  const out: Record<string, string> = {};
  const uzorci: Array<{ kljuc: string; re: RegExp }> = [
    { kljuc: 'dimenzije', re: /dimenzij[ea]\s*[:\-–]?\s*([0-9.,x×*\s]{3,30}(?:cm|mm|m)?)/i },
    { kljuc: 'sirina', re: /(?:širina|sirina)\s*[:\-–]?\s*([0-9.,]+\s*(?:cm|mm|m)?)/i },
    { kljuc: 'visina', re: /visina\s*[:\-–]?\s*([0-9.,]+\s*(?:cm|mm|m)?)/i },
    { kljuc: 'dubina', re: /dubin[ae]\s*[:\-–]?\s*([0-9.,]+\s*(?:cm|mm|m)?)/i },
    { kljuc: 'materijal', re: /materijal\s*[:\-–]?\s*([A-Za-zČĆŽŠĐčćžšđ0-9 \-]{2,28})/i },
    { kljuc: 'tezina', re: /(?:težina|tezina|masa)\s*[:\-–]?\s*([0-9.,]+\s*(?:kg|g)?)/i },
    { kljuc: 'boja', re: /boja\s*[:\-–]?\s*([A-Za-zČĆŽŠĐčćžšđ ]{5,22})/i },
    { kljuc: 'nosivost', re: /nosivost\s*[:\-–]?\s*([0-9.,]+\s*(?:kg)?)/i },
  ];
  for (const { kljuc, re } of uzorci) {
    const m = tekst.match(re);
    if (m?.[1]) out[kljuc] = m[1].trim().replace(/\s+/g, ' ').slice(0, 60);
  }
  return out;
}

export interface ToolContext {
  store: Store;
  callId: string;
  /** Zadnja rečenica kupca — da alat prepozna šta kupac traži (npr. „koliko ukupno"). */
  lastUserText?: string;
  /** javlja dashboardu da je korisnik tražio razgovor sa zaposlenikom */
  onTransferRequested: (reason: string) => void;
  countToolCall: () => void;
}

const PARAM = {
  type: 'OBJECT',
  properties: {
    upit: {
      type: 'STRING',
      description:
        'Šta kupac traži, njegovim riječima. Npr. "komoda bijela", "vrtna stolica", "stolica do 100 KM".',
    },
    kategorija: {
      type: 'STRING',
      description: 'Kategorija proizvoda ako je poznata, npr. "Komoda", "Stolice", "Sofe".',
    },
    max_cijena: { type: 'NUMBER', description: 'Maksimalna cijena u KM, ako je kupac naveo budžet.' },
    samo_dostupno: { type: 'BOOLEAN', description: 'Ako kupac traži samo proizvode koji su dostupni.' },
    limit: { type: 'NUMBER', description: 'Koliko rezultata vratiti (1-10, default 5).' },
  },
  required: ['upit'],
};

export const TOOL_DECLARATIONS = [
  {
    name: 'zapisi_narudzbu',
    description:
      'Snima telefonsku narudžbu kupca. Koristi TEK kada imaš SVE podatke: ime, prezime, broj telefona, ' +
      'ADRESU i (poštanski broj ILI naziv grada), i kada su proizvodi poznati. ' +
      'Prije poziva OBAVEZNO ponovi kupcu broj telefona cifru po cifru da potvrdi.',
    parameters: {
      type: 'OBJECT',
      properties: {
        ime: { type: 'STRING', description: 'Ime kupca — TAČNO kako je izgovorio, bez ispravljanja.' },
        prezime: { type: 'STRING', description: 'Prezime kupca — TAČNO kako je izgovorio.' },
        telefon: {
          type: 'STRING',
          description: 'Broj telefona samo cifre, npr. "061123456" ili "+38761123456".',
        },
        adresa: {
          type: 'STRING',
          description: 'Adresa za dostavu: ulica i broj, npr. "Zmaja od Bosne 12". OBAVEZNO traži od kupca.',
        },
        postanski_broj: {
          type: 'STRING',
          description:
            'Poštanski broj, npr. "71000". Ako kupac NE ZNA poštanski broj, pitaj ga za NAZIV GRADA i ostavi ovo prazno.',
        },
        grad: {
          type: 'STRING',
          description: 'Naziv grada — koristi kad kupac ne zna poštanski broj (npr. "Sarajevo").',
        },
        proizvodi: {
          type: 'ARRAY',
          description: 'Proizvodi koje kupac naručuje (naziv iz kataloga, količina, cijena).',
          items: {
            type: 'OBJECT',
            properties: {
              naziv: { type: 'STRING', description: 'Tačan naziv proizvoda iz kataloga.' },
              kolicina: { type: 'NUMBER', description: 'Količina (default 1).' },
              cijena: { type: 'NUMBER', description: 'Cijena po komadu u KM, kako je alat vratio.' },
            },
            required: ['naziv'],
          },
        },
        napomena: { type: 'STRING', description: 'Sve što je kupac dodatno rekao (boja, željeni termin, sprat).' },
      },
      required: ['ime', 'prezime', 'telefon', 'adresa', 'proizvodi'],
    },
  },
  {
    name: 'izracunaj_ukupno',
    description:
      'Izračuna UKUPNU cijenu za ono što kupac želi, sa količinskim popustom (2-4: 5%, 5-9: 7%, 10+: 10%) ' +
      'i sa podsjetnikom na dostavu. OBAVEZNO koristi ovaj alat kad kupac pita "koliko ukupno", "ukupna cijena", ' +
      '"koliko košta sve", "sa popustom" ili prije nego zapišeš narudžbu. NIKAD ne računaj u glavi. ' +
      'Pozovi ga ODMAH kad kupac pita — ne pitaj kupca "želite li da obračunam", on je već pitao.',
    parameters: {
      type: 'OBJECT',
      properties: {
        proizvodi: {
          type: 'ARRAY',
          description: 'Stavke za obračun (naziv iz kataloga, količina, cijena po komadu iz kataloga).',
          items: {
            type: 'OBJECT',
            properties: {
              naziv: { type: 'STRING', description: 'Tačan naziv proizvoda iz kataloga.' },
              kolicina: { type: 'NUMBER', description: 'Količina (default 1).' },
              cijena: { type: 'NUMBER', description: 'Cijena po komadu u KM, kako je vratio katalog.' },
            },
            required: ['naziv'],
          },
        },
      },
      required: ['proizvodi'],
    },
  },
  {
    name: 'pretrazi_proizvode',
    description:
      'Pretražuje javnu ponudu proizvoda sa giga.ba. Koristi OBAVEZNO kad kupac pita za proizvod, cijenu, kategoriju ili dostupnost. Vraća naziv, cijenu u KM, dostupnost i link.',
    parameters: PARAM,
  },
  {
    name: 'detalji_proizvoda',
    description:
      'Vraća detalje jednog proizvoda iz javne ponude giga.ba (opis, specifikacije, cijena, dostupnost, link). Koristi kad kupac pita više o konkretnom proizvodu.',
    parameters: {
      type: 'OBJECT',
      properties: {
        identifikator: {
          type: 'STRING',
          description: 'Naziv proizvoda, handle (iz linka) ili šifra (SKU) proizvoda.',
        },
      },
      required: ['identifikator'],
    },
  },
  {
    name: 'info_dostava',
    description: 'Vraća provjerene informacije o dostavi (rokovi, cijena dostave po težini, područje dostave).',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'info_reklamacije',
    description: 'Vraća provjerene informacije o reklamacijama, vraćanju robe i povratu novca.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'prebaci_na_zaposlenika',
    description:
      'Koristi kad kupac traži razgovor sa čovjekom, ima žalbu ili pitanje na koje nemaš potvrđen odgovor. Zabilježi zahtjev za zaposlenika.',
    parameters: {
      type: 'OBJECT',
      properties: {
        razlog: { type: 'STRING', description: 'Kratko zašto je potreban zaposlenik.' },
        kontakt: { type: 'STRING', description: 'Telefon ili e-mail kupca, ako ga je dao.' },
      },
      required: ['razlog'],
    },
  },
];

let knowledgeCache: any = null;
function knowledge(): any {
  if (knowledgeCache) return knowledgeCache;
  try {
    knowledgeCache = JSON.parse(readFileSync(join(PROJECT_ROOT, 'data', 'knowledge.json'), 'utf8'));
  } catch (err) {
    log.warn(`Ne mogu pročitati data/knowledge.json: ${(err as Error).message}`);
    knowledgeCache = { topics: {} };
  }
  return knowledgeCache;
}

function trim(text: string | null, max = 700): string {
  if (!text) return '';
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

export interface OrderToolContext extends ToolContext {
  callId: string;
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  ctx.countToolCall();
  const started = Date.now();
  let result: Record<string, unknown>;

  switch (name) {
    case 'zapisi_narudzbu': {
      // --- SPAJANJE SA RADNOM VERZIJOM ---------------------------------
      // Model u svakom koraku pošalje samo podatak koji je upravo dobio, pa se
      // raniji gube. Zato svaki poziv dopunjuje radnu verziju vezanu za ovaj
      // poziv: ništa se ne prepisuje praznim vrijednostima.
      const radna = ctx.callId ? ctx.store.getOrderDraft(ctx.callId) : {};
      const spoji = (novo: unknown, staro: unknown): unknown => {
        if (novo === undefined || novo === null) return staro;
        if (typeof novo === 'string' && novo.trim() === '') return staro;
        if (Array.isArray(novo) && novo.length === 0) return staro;
        return novo;
      };
      const podaci: Record<string, unknown> = { ...radna };
      for (const k of ['ime', 'prezime', 'telefon', 'adresa', 'postanski_broj', 'grad', 'proizvodi']) {
        podaci[k] = spoji(args[k], radna[k]);
      }

      const ime = String(podaci.ime ?? '').trim();
      const prezime = String(podaci.prezime ?? '').trim();
      let telefonRaw = String(podaci.telefon ?? '').trim();
      let telefon = telefonRaw.replace(/[^\d+]/g, '');
      let cifre = telefon.replace(/\D/g, '');

      // TELEFON IZ KUPČEVE REČENICE: ako model nije prenio broj (ili je prenio
      // samo dio), uzimamo ga iz onoga što je kupac stvarno izgovorio.
      // (19.12.2026 — kupac dao broj, model ga izgubio i pitao ponovo.)
      if (cifre.length < 6) {
        const izRecenice = telefonIzRecenice(String(ctx.lastUserText ?? ''));
        if (izRecenice.length >= 6) {
          telefon = izRecenice;
          cifre = izRecenice;
          telefonRaw = izRecenice;
          log.info(`Telefon uzet iz kupčeve rečenice: ${izRecenice.slice(0, 3)}… (${izRecenice.length} cifara).`);
        }
      }

      // KORPA SE PUNI, NE PREPISUJE: ako je kupac prije tražio jedan artikal, a
      // sada drugi, oba moraju ostati u narudžbi (19.12.2026 — prvi artikal se gubio).
      const stariArtikli = Array.isArray(radna.proizvodi)
        ? (radna.proizvodi as Array<Record<string, unknown>>)
        : [];
      const noviArtikli = Array.isArray(podaci.proizvodi)
        ? (podaci.proizvodi as Array<Record<string, unknown>>)
        : [];
      const spojeno = [...stariArtikli];
      for (const n of noviArtikli) {
        const naziv = String(n?.naziv ?? '').trim().toLowerCase();
        if (!naziv) continue;
        const idx = spojeno.findIndex((x) => String(x?.naziv ?? '').trim().toLowerCase() === naziv);
        if (idx >= 0) spojeno[idx] = { ...spojeno[idx], ...n };
        else spojeno.push(n);
      }
      const rawItems = spojeno;
      const proizvodi = rawItems
        .map((p) => {
          const item = p as Record<string, unknown>;
          const naziv = String(item?.naziv ?? '').trim();
          if (!naziv) return null;
          const kolicina = Number(item?.kolicina ?? 1);
          const cijena = item?.cijena !== undefined ? Number(item.cijena) : null;
          return {
            naziv,
            kolicina: Number.isFinite(kolicina) && kolicina > 0 ? Math.floor(kolicina) : 1,
            cijena: cijena !== null && Number.isFinite(cijena) ? cijena : null,
          };
        })
        .filter((x): x is { naziv: string; kolicina: number; cijena: number | null } => x !== null);

      // ADRESA + (POŠTANSKI BROJ ili GRAD) — pravilo za dostavu.
      const adresa = String(podaci.adresa ?? '').trim();
      const postanskiRaw = String(podaci.postanski_broj ?? '').trim();
      const postanski = postanskiRaw.replace(/[^\d]/g, '');
      const grad = String(podaci.grad ?? '').trim();

      // Sačuvaj radnu verziju (spojene podatke) prije provjere — da sljedeći
      // poziv alata nastavi odavde, a ne ispočetka.
      if (ctx.callId) {
        ctx.store.saveOrderDraft(ctx.callId, {
          ime,
          prezime,
          telefon,
          adresa,
          postanski_broj: postanskiRaw,
          grad,
          proizvodi,
        });
      }

      const manjkavosti: string[] = [];
      if (ime.length < 2) manjkavosti.push('ime');
      if (prezime.length < 2) manjkavosti.push('prezime');
      if (cifre.length < 6) manjkavosti.push('telefon (premalo cifara)');
      if (adresa.length < 3) manjkavosti.push('adresa (ulica i broj)');
      if (!postanski && grad.length < 2) manjkavosti.push('poštanski broj ILI naziv grada');
      if (proizvodi.length === 0) manjkavosti.push('bar jedan proizvod');

      if (manjkavosti.length > 0) {
        // Tačno pitanje za prvi podatak koji fali — da model ne mora sam da
        // zaključuje šta je sljedeće (tu je znao „zaboraviti" da nastavi).
        const prvo = String(manjkavosti[0] ?? '');
        const pitanje =
          /ime/i.test(prvo) && !/prezime/i.test(prvo)
            ? 'Kako se zovete?'
            : /prezime/i.test(prvo)
              ? 'Vaše prezime, molim?'
              : /telefon/i.test(prvo)
                ? 'Broj telefona, molim?'
                : /adresa/i.test(prvo)
                  ? 'Ulicu i broj, molim?'
                  : /poštanski|postanski|grad/i.test(prvo)
                    ? 'Poštanski broj, a ako ga ne znate, samo naziv grada?'
                    : /proizvod/i.test(prvo)
                      ? 'Koji artikal i koliko komada?'
                      : 'Možete li mi ponoviti taj podatak?';
        result = {
          ok: false,
          nedostaje: manjkavosti,
          sljedece_pitanje: pitanje,
          // ŠTA JE VEĆ PRIKUPLJENO — da model nikad ne pita ponovo isto.
          prikupljeno: {
            ime: ime || null,
            prezime: prezime || null,
            telefon: cifre.length >= 6 ? cifre : null,
            adresa: adresa || null,
            postanski_broj: postanski || null,
            grad: grad || null,
          },
          pravilo: 'Podatke iz polja prikupljeno NIKADA ne traži ponovo. Pitaj samo ono što je u sljedece_pitanje.',
          // Korpa: sve što je kupac do sada tražio (da ništa ne „zaboravi").
          korpa: proizvodi.map((p) => ({ naziv: p.naziv, kolicina: p.kolicina })),
          poruka:
            'Narudžba JOS NIJE zapisana (to je normalno — podaci se skupljaju). Nedostaje: ' +
            manjkavosti.join(', ') +
            '. Postavi kupcu SAMO ovo pitanje: "' +
            pitanje +
            '" i ništa više. Kad ti odgovori, odmah ponovo pozovi ovaj alat sa svim podacima koje imaš.',
        };
      } else {
        // Dopuni cijenu i stanje iz kataloga (model ne mora sve da prenese tačno).
        const nedostupno: string[] = [];
        /** Ključ artikla za popust: isti proizvod (ista boja i dimenzije dolaze iz istog artikla). */
        const kljuc = (naziv: string): string => {
          const found = nadjiPoNazivu(ctx.store, naziv);
          return (found?.handle ?? naziv).toLowerCase().trim();
        };

        for (const p of proizvodi) {
          const found = nadjiPoNazivu(ctx.store, p.naziv);
          if ((p.cijena === null || p.cijena === 0) && found) p.cijena = found.price ?? null;
          if (found && found.available !== 1) nedostupno.push(found.title);
        }

        // ── KOLIČINSKI POPUST ────────────────────────────────────────────
        // Računa se u products/pricing.ts (2–4: 5%, 5–9: 7%, 10+: 10%). Ništa drugo.
        const obracun = obracunaj(
          proizvodi.map((p) => ({ naziv: p.naziv, kolicina: p.kolicina, cijena: p.cijena, kljuc: kljuc(p.naziv) })),
        );
        const ukupnoPrije = obracun.ukupno_prije_popusta_km;
        const popustUkupno = obracun.popust_ukupno_km;
        const popusti = obracun.popusti.map((g) => ({
          artikal: g.artikal,
          kolicina: g.kolicina,
          popust_procenat: g.popust_procenat,
          popust_km: g.popust_km,
          popust_izgovor: cijenaRijecima(g.popust_km),
        }));
        const ukupno = obracun.ukupno_km;

        const order = ctx.store.createOrder({
          callId: ctx.callId,
          ime,
          prezime,
          telefon,
          adresa,
          postanskiBroj: postanski || null,
          grad: grad || null,
          proizvodi,
          napomena: args.napomena ? String(args.napomena) : null,
        });
        // Narudžba je zapisana — radna verzija više ne treba.
        if (ctx.callId) ctx.store.clearOrderDraft(ctx.callId);
        result = {
          ok: true,
          broj_narudzbe: order.id,
          ime,
          prezime,
          telefon,
          adresa,
          postanski_broj: postanski || null,
          grad: grad || null,
          proizvoda: proizvodi.length,
          ukupno_prije_popusta_km: Math.round(ukupnoPrije * 100) / 100,
          popusti,
          popust_ukupno_km: Math.round(popustUkupno * 100) / 100,
          popust_ukupno_izgovor: popustUkupno > 0 ? cijenaRijecima(popustUkupno) : null,
          ukupno_km: ukupno,
          ukupno_izgovor: cijenaRijecima(ukupno),
          ...(nedostupno.length > 0 ? { upozorenje_nedostupno: nedostupno } : {}),
          poruka:
            `Narudžba #${order.id} je zapisana. Ponovi kupcu: ime i prezime, broj telefona, adresu sa gradom, ` +
            'šta je naručio i ukupan iznos. Reci da će ga kontaktirati radi potvrde. Ne dodaj nove podatke.' +
            (popusti.length > 0
              ? ' KUPAC IMA POPUST NA KOLIČINU — reci mu tačan procenat i uštedu (koristi polja popusti i popust_ukupno_izgovor).'
              : '') +
            (nedostupno.length > 0
              ? ' PAŽNJA: neki naručeni proizvod trenutno nije na stanju — reci kupcu da ćemo provjeriti dostupnost i javiti mu se.'
              : ''),
        };
        log.info(
          `Narudžba #${order.id}: ${ime} ${prezime}, ${telefon}, ${adresa}, ${proizvodi.length} proizvoda, ` +
            `popust ${popustUkupno} KM, ukupno ${ukupno} KM.`,
        );
      }
      break;
    }

    case 'izracunaj_ukupno': {
      // Model ponekad pošalje drugačiji oblik (stavke, JSON tekst, jedno ime).
      // Umjesto da obračun padne, prihvatamo sve razumne oblike.
      let rawItems: unknown[] = [];
      if (Array.isArray(args.proizvodi)) rawItems = args.proizvodi;
      else if (Array.isArray(args.stavke)) rawItems = args.stavke;
      else if (typeof args.proizvodi === 'string') {
        try {
          const parsed = JSON.parse(args.proizvodi);
          if (Array.isArray(parsed)) rawItems = parsed;
        } catch {
          /* nije JSON — tretiraj kao jedno ime */
        }
      }
      if (rawItems.length === 0 && (args.naziv || args.artikal || args.ime)) {
        rawItems = [{ naziv: args.naziv ?? args.artikal ?? args.ime, kolicina: args.kolicina }];
      }
      const stavke: Stavka[] = [];
      for (const p of rawItems) {
        const item = p as Record<string, unknown>;
        const naziv = String(item?.naziv ?? item?.ime ?? item?.artikal ?? item?.name ?? '').trim();
        if (!naziv) continue;
        const kolicina = Math.max(
          1,
          Math.floor(
            Number(item?.kolicina ?? item?.kolicina_kom ?? item?.komada ?? item?.qty ?? 1),
          ) || 1,
        );
        let cijena = item?.cijena !== undefined && item.cijena !== null ? Number(item.cijena) : null;
        const found = nadjiPoNazivu(ctx.store, naziv);
        if ((cijena === null || !Number.isFinite(cijena)) && found) cijena = found.price ?? null;
        stavke.push({
          naziv: found?.title ?? naziv,
          kolicina,
          cijena: cijena !== null && Number.isFinite(cijena) ? cijena : null,
          kljuc: found?.handle ?? naziv,
        });
      }

      if (!stavke.length) {
        log.warn(`izracunaj_ukupno bez stavki — poslani argumenti: ${JSON.stringify(args).slice(0, 300)}`);
        result = { ok: false, poruka: 'Nema stavki za obračun. Pitaj kupca šta tačno želi i koliko komada.' };
      } else {
        const o = obracunaj(stavke);
        result = {
          ok: true,
          stavke: stavke.map((s) => ({
            naziv: s.naziv,
            kolicina: s.kolicina,
            cijena_kom: s.cijena,
            cijena_kom_izgovor: cijenaRijecima(s.cijena),
          })),
          ukupno_prije_popusta_km: o.ukupno_prije_popusta_km,
          ukupno_prije_popusta_izgovor: cijenaRijecima(o.ukupno_prije_popusta_km),
          popusti: o.popusti.map((g) => ({
            artikal: g.artikal,
            kolicina: g.kolicina,
            popust_procenat: g.popust_procenat,
            popust_km: g.popust_km,
            popust_izgovor: cijenaRijecima(g.popust_km),
          })),
          popust_ukupno_km: o.popust_ukupno_km,
          popust_ukupno_izgovor: o.ima_popusta ? cijenaRijecima(o.popust_ukupno_km) : null,
          ukupno_km: o.ukupno_km,
          ukupno_izgovor: cijenaRijecima(o.ukupno_km),
          // Privremeno pravilo vlasnika: dostava min 10 KM i po težini; tačan iznos — operater.
          dostava: {
            minimum_km: 10,
            obracun: 'po težini pošiljke',
            napomena:
              'Trošak dostave nije uračunat u ovaj iznos. Dostava je minimalno deset maraka i obračunava se po težini pošiljke. ' +
              'Za tačan iznos dostave najbolje je pitati operatera — reci to kupcu ljubazno.',
            dostava_izgovor: 'minimalno deset maraka, po težini pošiljke',
          },
          poruka:
            'Ovo je izračun — prenesi kupcu ukupan iznos i popust ako postoji, i napomeni dostavu ' +
            '(minimalno deset maraka, po težini; tačan iznos potvrđuje operater). Ne mijenjaj brojeve.',
        };
      }
      break;
    }

    case 'pretrazi_proizvode': {
      // Ispravi pogrešno prepoznat brend prije pretrage („nalis" -> „NAELIS").
      const sirovUpit = String(args.upit ?? '').trim();
      let { upit: query, ispravke: brendIspravke } = ispraviBrendove(ctx.store, sirovUpit);

      // --- PAMĆENJE TOKA RAZGOVORA -------------------------------------
      // Kupac nastavlja o ISTOM artiklu („a u crnoj?", „koliko komada ima?",
      // „a jeftinije?"). Tada upit nema nijednu vrstu artikla — ranije bi alat
      // tražio bukvalno „u crnoj" i vratio ništa. Sada se vraćamo na prethodni upit.
      const rijeciUpita = rijeciUpitaBezBrojeva(query);
      const imaVrstu = rijeciUpita.some((t) => porodica(t) !== null);
      const zadnji = ZADNJI_KONTEKST.get(ctx.callId);
      // Nastavak je SAMO ako su sve riječi osobine (boja, količina, cijena, „taj").
      // Inače bi brend („pulsar") bio shvaćen kao nastavak prethodne pretrage.
      const nastavakRazgovora =
        Boolean(zadnji) &&
        query.length > 0 &&
        !imaVrstu &&
        rijeciUpita.length > 0 &&
        rijeciUpita.length <= 3 &&
        rijeciUpita.every((t) => SVE_OSOBINE.test(t) || KORIJENI_BOJA.some((b) => fold(t).startsWith(b)));
      if (nastavakRazgovora && zadnji) {
        log.info(`Pretraga: nastavak razgovora „${query}" -> ponovo „${zadnji.upit}".`);
        query = zadnji.upit;
      }
      if (brendIspravke.length > 0) {
        log.info(`Ispravljen brend u upitu: ${JSON.stringify(brendIspravke)}`);
      }
      const limit = Number(args.limit ?? 5);

      // --- CIJENA IZ KUPČEVE REČENICE -----------------------------------
      // „Trpezarijske stolice iznose 60 maraka" — model često ne pošalje
      // max_cijena, pa se budžet izgubi i agent kaže „nemamo po toj cijeni"
      // iako artikal od 60 KM postoji. Zato server sam izvuče cijenu.
      const tekstKupca = String(ctx.lastUserText ?? '');
  const cijenaRecenice = cijenaIzRecenice(tekstKupca);
  // Ako je kupac rekao samo „50 maraka" (bez „do/ispod"), to je TAČNA cijena —
  // čak i ako je model poslao max_cijena (tada bi filter bio preširok).
  const budzetRijec = /\b(do|ispod|manje od|najvise|najviše|budzet|budžet|do\s*\d)/i.test(
    fold(tekstKupca),
  );
      const cijenaArg = args.max_cijena !== undefined ? Number(args.max_cijena) : undefined;
      // Kupac NIJE rekao „do/ispod" — onda je to TAČNA cijena, bez obzira što je
      // model poslao max_cijena (tada je lista bila „do 75" i tačan model se izgubi).
      const cijenaFilter = cijenaRecenice
        ? budzetRijec
          ? cijenaRecenice
          : ({ vrsta: 'tacno', vrijednost: cijenaRecenice.vrijednost } as const)
        : Number.isFinite(cijenaArg as number)
          ? ({ vrsta: 'tacno', vrijednost: Number(cijenaArg) } as const)
          : null;

      const params = {
        query,
        category: args.kategorija ? String(args.kategorija) : undefined,
        maxPrice: cijenaFilter
          ? cijenaFilter.vrsta === 'do'
            ? cijenaFilter.vrijednost
            : cijenaFilter.vrsta === 'raspon'
              ? (cijenaFilter.do ?? cijenaFilter.vrijednost)
              : Math.round(cijenaFilter.vrijednost * 1.1)
          : undefined,
        minPrice: cijenaFilter
          ? cijenaFilter.vrsta === 'tacno'
            ? Math.max(1, Math.round(cijenaFilter.vrijednost * 0.9))
            : cijenaFilter.vrsta === 'raspon'
              ? cijenaFilter.vrijednost
              : undefined
          : undefined,
        availableOnly: Boolean(args.samo_dostupno),
        // Kad filtriramo po cijeni, uzimamo ŠIRI uzorak: inače limit presiječe
        // tačan model prije nego se cijena uopšte provjeri (20.12.2026 — KODU 75).
        limit: cijenaFilter ? Math.max(40, Number.isFinite(limit) ? limit : 8) : Number.isFinite(limit) ? limit : 5,
      };
      // Mjere iz upita — ALI samo kad upit stvarno govori o mjerama.
      // Inače riječ „sto" (stol) bude pročitana kao broj 100 i pokvari pretragu.
      const upitKazeMjere =
        /dimenzij|visin|širin|sirin|dubin|cm\b|puta|\d+\s*[x*×]\s*\d+/i.test(query);
      const mjere = upitKazeMjere ? izvuciBrojeve(query).filter((n) => n >= 20) : [];
      // Prevedi engleske riječi u naše prije pretrage („gaming chair" -> „gaming stolica").
      const queryPrevod = query
        .split(/\s+/)
        .map((t) => normalizuj(t.toLowerCase()))
        .join(' ');
      const prevodPromijenjen = queryPrevod !== query.toLowerCase();
      // Porodicu artikla traži na PREVEDENOM upitu („coffee table" -> „klub sto").
      const queryPor = prevodPromijenjen ? queryPrevod : query;

      let rows = ctx.store.searchProducts(params);
      if (prevodPromijenjen) {
        const poPrevodn = ctx.store.searchProducts({ ...params, query: queryPrevod, limit: 10 });
        if (poPrevodn.length > 0) {
          const mapa = new Map<string, (typeof rows)[number]>();
          for (const r of [...poPrevodn, ...rows]) if (!mapa.has(r.handle)) mapa.set(r.handle, r);
          rows = [...mapa.values()];
          log.info(`Prevod upita: "${query}" -> "${queryPrevod}" (+${poPrevodn.length} rezultata).`);
        }
      }
      let fuzzyUsed = false;
      let opusteno = false;
      let predlogSlicnog = false;

      /**
       * OPUŠTENA PRETRAGA — traži po svakoj riječi upita ponaosob.
       *
       * Zašto: FTS zahtijeva SVE riječi („klub sto dva okrugla" = 0), a kupac
       * opisno govori („neki sto, dva okrugla, za dnevni boravak"). Zato se ovdje
       * skupljaju kandidati po pojedinim riječima, a rangira ih provjera relevantnosti.
       */
      /** Riječi upita bez kratkih riječi — za prijavu nepotvrđenih detalja. */
      const tokeniUpita = (q: string): string[] =>
        q
          .toLowerCase()
          .replace(/[^a-z0-9čćžšđ\s]/g, ' ')
          .split(/\s+/)
          .filter((t) => t.length >= 3);

      /** Prepoznaj namjeru „koliko ukupno" iz kupčeve rečenice. */
      const zelisUkupno = (): boolean =>
        /\b(ukupno|sve skupa|sve ukupno|ukupna cijena|ukupnu cijenu|sa popustom|s popustom|koliko (me |mi )?(sve )?(ko|koš|kos)ta sve|koliko sve)\b/i.test(
          String(ctx.lastUserText ?? ''),
        );

      const poRijeci = (): typeof rows => {
        const sirove = query
          .toLowerCase()
          .replace(/[^a-z0-9čćžšđ\s]/g, ' ')
          .split(/\s+/)
          .filter((t) => t.length >= 3)
          .slice(0, 6);
        // Traži i po izvornoj i po normalizovanoj riječi: „fioke" -> „ladica",
        // „tri" -> „3". Bez toga se promaši tačan artikal (AURA LADIČAR 3 LADICE).
        const rijeci = [
          ...new Set([
            ...sirove,
            ...sirove.map(normalizuj),
            // jednina/množina: „trpezarijske stolice" -> „trpezarijska stolica"
            ...sirove.flatMap((t) => varijante(t)),
            ...sirove.flatMap((t) => varijante(normalizuj(t))),
          ]),
        ];
        const mapa = new Map<string, (typeof rows)[number]>();
        for (const r of rijeci) {
          for (const row of ctx.store.searchProducts({ ...params, query: r, limit: 8 })) {
            if (!mapa.has(row.handle)) mapa.set(row.handle, row);
          }
        }
        return [...mapa.values()];
      };

      // --- TVRDA PROVJERA RELEVANTNOSTI --------------------------------
      // Red koji ne odgovara upitu odbacuje se PRIJE nego ga model vidi, pa model
      // ne može progovoriti o pogrešnom artiklu („traka za trčanje Pulsar ormarić").
      let odbaceno = 0;
      let sigurnost: 'visoka' | 'srednja' | 'niska' = 'visoka';
      let nedostaje: string[] = [];

      const primijeniFilter = (): void => {
        if (rows.length === 0 || !query) return;
        const f = filtriraj(query, rows, { priblizno: fuzzyUsed });
        rows = f.rows;
        odbaceno += f.odbaceno;
        sigurnost = f.sigurnost;
        nedostaje = f.nedostaje;
        const por = istaPorodica(queryPor, rows);
        rows = por.rows;
        odbaceno += por.odbaceno;
        if (por.odbaceno > 0) {
          log.info(`Pretraga "${query}": odbačeno ${por.odbaceno} iz pogrešne vrste artikla (${por.trazena}).`);
        }
      };

      primijeniFilter();

      // Pretraga nije dala ništa upotrebljivo (FTS je vratio šum ili ništa) —
      // probaj po svakoj riječi ponaosob, pa ponovo filtriraj.
      if (rows.length === 0 && query) {
        rows = poRijeci();
        opusteno = rows.length > 0;
        odbaceno = 0;
        if (opusteno) log.info(`Pretraga "${query}": opušteno po riječima, ${rows.length} kandidata.`);
        primijeniFilter();
      }

      // I dalje ništa — probaj približno (pogrešno prepoznat govor: "pulsar" -> "pull star").
      if (rows.length === 0 && query) {
        rows = ctx.store.fuzzySearch(query, params.limit);
        fuzzyUsed = rows.length > 0;
        if (fuzzyUsed) log.info(`Fuzzy pretraga za "${query}" našla ${rows.length} proizvoda.`);
        primijeniFilter();
      }

      // --- MJERE: prvo probaj po mjerama, pa po tekstu ------------------
      let mjereNadene: number[] = [];
      let dostupneMjere: string[] = [];
      if (mjere.length >= 2 || (mjere.length === 1 && upitKazeMjere)) {
        const rijeciTipa = tokeniUpita(query).filter((t) => !/^\d+$/.test(t));
        let poMjerama = ctx.store.searchByDimensions(mjere, rijeciTipa, 40);
        // BREND IMA PREDNOST: ako upit ima brend („NAELIS"), mjere samo sužavaju
        // taj brend — ne smiju dovesti drugi artikal sa istim mjerama.
        const brendRijeci = rijeciTipa.filter(
          (t) => t.length >= 4 && !/^\d+$/.test(t) && porodica(t) === null,
        );
        if (brendRijeci.length > 0 && poMjerama.length > 0) {
          const saBrendom = poMjerama.filter((r) => {
            const naslov = fold(r.title);
            return brendRijeci.some((b) => naslov.includes(fold(b)));
          });
          if (saBrendom.length > 0) poMjerama = saBrendom;
          else poMjerama = []; // brend nema te mjere — ne nudi drugi brend
        }
        if (poMjerama.length > 0) {
          // Ako upit kaže i vrstu („ormar"), zadrži samo tu vrstu.
          const istaVrsta = porodica(queryPor) ? istaPorodica(queryPor, poMjerama).rows : [];
          const izbor = istaVrsta.length > 0 ? istaVrsta : poMjerama;
          // Prvo artikli čiji naziv sadrži ono što je kupac rekao („ormar", „gorm"),
          // pa tek onda ostali sa istim mjerama (npr. polica 180 kad traži ormar 180).
          const poklapanja = (naslov: string): number => {
            const n = fold(naslov);
            return rijeciTipa.filter((t) => n.includes(fold(normalizuj(t)))).length;
          };
          izbor.sort((a, b) => poklapanja(b.title) - poklapanja(a.title));
          rows = izbor.slice(0, Math.max(3, params.limit));
          mjereNadene = mjere;
          odbaceno = 0;
          sigurnost = 'visoka';
          log.info(`Pretraga "${query}": mjere ${mjere.join('x')} -> ${rows.length} artikala.`);
        } else {
          // Mjere ne postoje — javi koje mjere imamo (za tu vrstu).
          const istaVrsta = porodica(queryPor) ? istaPorodica(queryPor, rows).rows : rows;
          dostupneMjere = [
            ...new Set(
              (istaVrsta.length ? istaVrsta : rows)
                .map((r) => r.dims || brojeviIzNaslova(r.title).join('x'))
                .filter((d): d is string => Boolean(d)),
            ),
          ].slice(0, 5);
          log.info(`Pretraga "${query}": nema mjera ${mjere.join('x')}; dostupno: ${dostupneMjere.join(', ')}`);
        }
      }

      if (odbaceno > 0) {
        log.info(`Pretraga "${query}": ukupno odbačeno ${odbaceno} rezultata koji ne odgovaraju upitu.`);
      }

      // --- TREĆI STEPEN: predloži slično umjesto „nemamo" ------------------
      // Ako i poslije opuštanja nijedan red nije dovoljno dobar, uzimamo najbliže
      // po djelimičnom poklapanju i vraćamo ih OZNAČENE kao slične. Kupcu je
      // korisnije da čuje šta imamo nego golu riječ „nemamo".
      if (rows.length === 0 && query) {
        const pool = poRijeci();
        // Predlažemo samo artikle iz ISTE VRSTE (ormar → ormar, sto → sto).
        // Ako kupac traži veš mašinu, ne nudi mu ormarić za veš mašinu.
        const ista = istaPorodica(queryPor, pool).rows;
        const kandidati = ista
          .map((r) => ({ r, o: ocjena(query, r.title, r.product_type) }))
          .filter((x) => x.o.matched.length > 0)
          .sort((a, b) => b.o.score - a.o.score || b.o.matched.length - a.o.matched.length)
          .slice(0, 3)
          .map((x) => x.r);

        if (kandidati.length > 0) {
          rows = kandidati;
          sigurnost = 'niska';
          log.info(`Pretraga "${query}": nema tačnog, predlažem ${kandidati.length} sličnih.`);
          predlogSlicnog = true;
          // Preračunaj šta od upita nije potvrđeno — u ovom koraku su redovi novi.
          const potvrdjeno = new Set<string>();
          for (const r of rows) {
            for (const m of ocjena(query, r.title, r.product_type).matched) {
              potvrdjeno.add(normalizuj(m));
            }
          }
          nedostaje = [...new Set(tokeniUpita(query).map(normalizuj))].filter(
            (x) => !potvrdjeno.has(x),
          );
        }
      }

      // --- VELIČINA (npr. „jelka od 2.4 visine") ------------------------
      // Gola cifra „2.4" se u pretrazi izgubi; ovdje je prepoznajemo kao visinu
      // i stavljamo tačan model na prvo mjesto (19.12.2026 — „ne znam" za jelku 2.4).
      const tekstUpita = query.toLowerCase().replace(/,/g, '.');
      const mV =
        tekstUpita.match(/(\d+(?:\.\d+)?)\s*(?:m\b|met|metra|metar)/) ??
        // Gola decimala („jelka 2.4") — u govoru o namještaju to je skoro uvijek visina/dužina.
        tekstUpita.match(/(?<![\d.])(\d+\.\d+)(?![\d])/);
      const visinaV = tekstUpita.match(/(?:visin[aeu]\s*(\d+(?:\.\d+)?))|((\d+(?:\.\d+)?)\s*visin)/);
      const velicina = mV?.[1] ?? visinaV?.[1] ?? visinaV?.[3] ?? null;
      let velicinaNadena = false;
      if (velicina && rows.length > 0) {
        const v = String(Number(velicina));
        const tacni = rows.filter((r) => {
          const t = `${r.title} ${r.dims ?? ''}`.toLowerCase().replace(/,/g, '.');
          return new RegExp(`(^|[^0-9.])${v.replace('.', '\\.')}([^0-9]|$)`).test(t);
        });
        if (tacni.length > 0) {
          rows = tacni;
          velicinaNadena = true;
          predlogSlicnog = false;
          sigurnost = 'visoka';
          log.info(`Pretraga "${query}": veličina ${velicina} -> ${rows.length} artikala.`);
        }
      }

      // SETOVI SAMO AKO KUPAC TRAŽI SET (20.12.2026). Set je svaki naslov
      // koji sadrži riječ SET (npr. „MEZZON SET 6X STOLICA + STO").
      const jeSet = (t: string): boolean => /(^|\s)set(\s|$)/i.test(t);
      const traziSet = /(^|\s)set(\s|$)/i.test(query);
      let setoviSaStrane: typeof rows = [];
      if (!traziSet) {
        setoviSaStrane = rows.filter((r) => jeSet(r.title));
        rows = rows.filter((r) => !jeSet(r.title));
        // Ako je JEDINI pogodak set (npr. „OMNIQUAD SET 4 OGLEDALA"), kupac ga
        // očigledno traži — vrati ga uz napomenu.
        if (rows.length === 0 && setoviSaStrane.length > 0) {
          rows = setoviSaStrane;
          setoviSaStrane = [];
        } else if (setoviSaStrane.length > 0) {
          // Brend se javlja SAMO u setu („EGELEV KLUB") — set je pravi pogodak.
          const kljucne = rijeciUpita.filter((t) => t.length >= 4 && porodica(t) === null);
          const uSetu = setoviSaStrane.filter((r) =>
            kljucne.some((k) => fold(r.title).includes(fold(k))),
          );
          const uRedovnim = rows.some((r) =>
            kljucne.some((k) => fold(r.title).includes(fold(k))),
          );
          if (uSetu.length > 0 && (!uRedovnim || uSetu.length > 0)) {
            const spojeno = new Map<string, (typeof rows)[number]>();
            for (const r of [...uSetu, ...rows]) spojeno.set(r.handle, r);
            rows = [...spojeno.values()];
          }
        }
      }
      // Ako poslije toga nema ničeg upotrebljivog (npr. ostao samo jastuk za
      // stolice), traži ponovo po SAMOJ vrsti artikla — nikad ne reci da nema stolica.
      const vrstaUpita = rijeciUpita.map((t) => porodica(t)).find((p) => p);
      const imaPravu = rows.some(
        (r) => !vrstaUpita || porodice(r.title).has(vrstaUpita.naziv),
      );
      if (!traziSet && rows.length < 2) {
        // Isti upit sa većim uzorkom — limit je presjekao prave artikle.
        const sire = ctx.store.searchProducts({ ...params, query, limit: 40 }).filter((r) => !jeSet(r.title));
        if (sire.length > rows.length) {
          rows = sire;
          log.info(`Pretraga "${query}": uzet širi uzorak (${rows.length}).`);
        }
      }
      if (!traziSet && rijeciUpita.length > 0 && rows.length < 40) {
        // Malo rezultata — pojačaj pojedinačnim riječima (jednina/množina).
        const spojeno = new Map<string, (typeof rows)[number]>();
        for (const r of rows) spojeno.set(r.handle, r);
        for (const t of rijeciUpita.flatMap((w) => varijante(normalizuj(w)))) {
          for (const r of ctx.store.searchProducts({ query: t, limit: 40 })) {
            if (jeSet(r.title)) continue;
            if (!spojeno.has(r.handle)) spojeno.set(r.handle, r);
          }
        }
        if (spojeno.size > rows.length) {
          rows = [...spojeno.values()];
          log.info(`Pretraga "${query}": dopunjeno po riječima (${rows.length}).`);
        }
      }
      if (!traziSet && vrstaUpita && (!imaPravu || rows.length < 2)) {
        const poVrsti = new Map<string, (typeof rows)[number]>();
        const clanovi = [
          ...clanoviPorodice(vrstaUpita.naziv),
          ...rijeciUpita.filter((t) => porodica(t)),
        ];
        for (const t of clanovi.flatMap((w) => varijante(normalizuj(w)))) {
          for (const r of ctx.store.searchProducts({ query: t, limit: 20 })) {
            if (jeSet(r.title)) continue;
            if (!porodice(r.title).has(vrstaUpita.naziv)) continue;
            if (!poVrsti.has(r.handle)) poVrsti.set(r.handle, r);
          }
        }
        if (poVrsti.size > 0) {
          // DODAJ, ne zamijeni: tačan pogodak (FURY GAMING STOLICA) mora ostati.
          const spojeno = new Map<string, (typeof rows)[number]>();
          for (const r of [...rows, ...poVrsti.values()]) spojeno.set(r.handle, r);
          rows = [...spojeno.values()];
          sigurnost = 'srednja';
          log.info(`Pretraga "${query}": nema pogotka, uzeta vrsta "${vrstaUpita.naziv}" (${rows.length}).`);
        }
      }

      // TAČNA CIJENA: kupac je rekao „noćni ormarić za 40 maraka" — pokaži SAMO
      // modele od 40 KM, ne sve do 40 (20.12.2026 — nabrajala je 35 KM).
      // Dopuni SVE što ima tu cijenu i traženu vrstu (FTS to često zakopa).
      if (cijenaFilter) {
        const minC = cijenaFilter.vrsta === 'tacno' ? cijenaFilter.vrijednost - 1 : cijenaFilter.vrijednost;
        const maxC =
          cijenaFilter.vrsta === 'tacno'
            ? cijenaFilter.vrijednost + 1
            : cijenaFilter.vrsta === 'raspon'
              ? (cijenaFilter.do ?? cijenaFilter.vrijednost)
              : cijenaFilter.vrijednost;
        const poCijeni = ctx.store.byPriceRange(minC, maxC, rijeciUpita, 40);
        if (poCijeni.length > 0) {
          const spojeno = new Map<string, (typeof rows)[number]>();
          for (const r of [...rows, ...poCijeni]) spojeno.set(r.handle, r);
          rows = [...spojeno.values()];
          log.info(`Pretraga "${query}": po cijeni ${minC}-${maxC} KM dodato ${poCijeni.length} (ukupno ${rows.length}).`);
        }
      }
      if (cijenaFilter && cijenaFilter.vrsta === 'tacno') {
        const tacni = rows.filter(
          (r) => r.price !== null && Math.abs(Number(r.price) - cijenaFilter.vrijednost) < 1,
        );
        if (tacni.length > 0) {
          rows = tacni;
          log.info(`Pretraga "${query}": samo modeli sa cijenom ${cijenaFilter.vrijednost} KM (${rows.length}).`);
        }
      }

      // KUĆNI LJUBIMCI NISU NAMJEŠTAJ: „krevet" za mačke ne smije doći prije
      // ljudskog kreveta (20.12.2026 — nudila je korpe za mačke).
      if (!/(mack|pas|ljubimac|akvarij|ptic)/i.test(fold(String(ctx.lastUserText ?? '')))) {
        const bezKucnih = rows.filter(
          (r) => !/(mack|ljubimac|korpa za|akvarij|ptic|kucica za)/i.test(fold(r.title)),
        );
        if (bezKucnih.length >= 2) rows = bezKucnih;
      }

      // OČISTI ŠUM: ako ima dovoljno jakih poklapanja, isključi slaba
      // („gaming stolica" ne smije vratiti ventilator i baštensku stolicu).
      // Ocjena po KORIJENU riječi (jednina/množina): „trpezarijske stolice" == „TRPEZARIJSKA STOLICA".
      const skor = (naslov: string): number => {
        const n = fold(naslov);
        return rijeciUpita.filter((w) =>
          varijante(normalizuj(w)).some((v) => n.includes(fold(v).slice(0, 6))),
        ).length;
      };
      if (rows.length > 3 && query) {
        const ocijenjeno = rows.map((r) => ({ r, s: skor(r.title) }));
        const najbolja = Math.max(...ocijenjeno.map((o) => o.s));
        const jaki = ocijenjeno.filter((o) => o.s >= Math.max(1, najbolja - 1)).map((o) => o.r);
        if (jaki.length >= 2 && jaki.length < rows.length) {
          rows = jaki;
          log.info(`Pretraga "${query}": uklonjeno ${ocijenjeno.length - jaki.length} slabih poklapanja.`);
        }
      }

      // DOSTUPNO PRVO: kupcu je beskorisno slušati spisak artikala kojih nema.
      // (19.12.2026 — na pitanje o jelkama nabrojala je uglavnom nedostupne.)
      rows = [...rows].sort((a, b) => {
        const razlika = skor(b.title) - skor(a.title);
        if (razlika !== 0) return razlika;
        // Kupac je rekao TAČNU cijenu — prvo ono što je tačno te cijene.
        if (cijenaFilter && cijenaFilter.vrsta === 'tacno') {
          const da = Math.abs((a.price ?? 0) - cijenaFilter.vrijednost);
          const db = Math.abs((b.price ?? 0) - cijenaFilter.vrijednost);
          if (da !== db) return da - db;
        }
        return (b.available ?? 0) - (a.available ?? 0);
      });
      // Konačan rez: najviše 8 najboljih (dovoljno za sve boje jednog modela).
      const najvise = Math.max(params.limit, 8);
      if (rows.length > najvise) rows = rows.slice(0, najvise);

      // BOJA IZ UPITA: ako kupac kaže „u crnoj", ostavi crne ako ih ima.
      const bojeTraze = rijeciUpita
        .map((t) => fold(t))
        .map((t) => KORIJENI_BOJA.find((b) => t.startsWith(b)))
        .filter((b): b is string => Boolean(b));
      if (bojeTraze.length > 0) {
        // „crnoj" u upitu -> u nazivu piše „CRNA": poredi KORIJEN boje, ne cijelu riječ.
        const saBojom = rows.filter((r) =>
          bojeTraze.some((b) => fold(r.title).split(/\s+/).some((w) => w.startsWith(b))),
        );
        if (saBojom.length > 0) {
          rows = saBojom;
        } else {
          // Te boje nema među prvih nekoliko — traži ponovo sa bojom u upitu.
          const ponovo = ctx.store.searchProducts({ ...params, query: `${query} ${bojeTraze[0]}`, limit: 10 });
          const filtrirano = ponovo.filter((r) =>
            bojeTraze.some((b) => fold(r.title).split(/\s+/).some((w) => w.startsWith(b))),
          );
          if (filtrirano.length > 0) rows = filtrirano;
        }
      }

      // ZAVRŠNA PROVJERA CIJENE — dopuna po riječima zna ubaciti skuplje artikle.
      if (cijenaFilter) {
        const uBudzetu = rows.filter((r) => {
          const c = Number(r.price ?? 0);
          if (cijenaFilter.vrsta === 'tacno') return Math.abs(c - cijenaFilter.vrijednost) < 1;
          if (cijenaFilter.vrsta === 'raspon') {
            return c >= cijenaFilter.vrijednost && c <= (cijenaFilter.do ?? cijenaFilter.vrijednost);
          }
          return c <= cijenaFilter.vrijednost;
        });
        if (uBudzetu.length > 0) rows = uBudzetu;
      }

      const dostupnih = rows.filter((r) => r.available === 1).length;
      const nedostupnih = rows.length - dostupnih;

      // Zapamti šta je kupac vidio — treba za obračun ukupne cijene.
      zapamtiArtikle(ctx.callId, rows);

      // --- PROVJERA POKRIVENOSTI NAZIVA -------------------------------
      // Ako kupac kaže pun naziv („REPOSE trpezarijska stolica"), a mi u
      // rezultatima IMAMO te riječi, onda NEMA nagađanja i NEMA „ne znam na koji
      // mislite". Ključne riječi upita moraju se naći u bar jednom nazivu.
      const kljucneRijeci = rijeciUpita.filter(
        (t) => t.length >= 4 && !KORIJENI_BOJA.some((b) => fold(t).startsWith(b)),
      );
      const pokriveno = kljucneRijeci.filter((k) =>
        rows.some((r) => fold(r.title).includes(fold(k)) || fold(r.title).includes(fold(normalizuj(k)))),
      );
      const nazivPotvrdjen = kljucneRijeci.length > 0 && pokriveno.length === kljucneRijeci.length;
      const bestPoNazivu = nazivPotvrdjen
        ? [...rows]
            .sort(
              (a, b) =>
                rijeciUpita.filter((t) => fold(b.title).includes(fold(t))).length -
                  rijeciUpita.filter((t) => fold(a.title).includes(fold(t))).length ||
                (b.available ?? 0) - (a.available ?? 0),
            )
            .slice(0, 3)
        : [];
      if (nazivPotvrdjen) {
        sigurnost = 'visoka';
        nedostaje = [];
        log.info(`Pretraga "${query}": naziv potvrđen (${pokriveno.join(', ')}).`);
      }

      // --- RAZUMIJEVANJE KUPČEVE REČENICE ------------------------------
      // Jezički model pretvara kupčevu rečenicu u strukturu (vrsta, brend, boja,
      // cijena). Rezultat se KORISTI da dopuni pretragu (nikad da je pokvari):
      //  • ako pretraga nije našla traženu VRSTU — traži po vrsti iz razumijevanja;
      //  • ako nije našla BREND — traži po brendu iz razumijevanja;
      //  • boja i cijena se primjenjuju kao filteri.
      let namjera: Namjera | null = null;
      // Jezički model zovemo samo kad pretraga nije jasna — inače bi svaki upit
      // čekao ~0,8 s (telefonski razgovor to ne trpi).
      const brendTacan =
        brendIspravke.length > 0 ||
        rijeciUpita.some((t) => {
          const v = t.toUpperCase();
          return porodica(t) === null && ctx.store.brands().includes(v);
        });
      const jasno = imaVrstu && rows.length >= 2 && sigurnost !== 'niska';
      const trebaRazumijevanje = !jasno && !brendTacan;
      if (trebaRazumijevanje && String(ctx.lastUserText ?? '').trim()) {
        const cfg = konfiguracija();
        if (cfg?.gemini.apiKey) {
          namjera = await razumijNamjeru(
            cfg.gemini.apiKey,
            cfg.gemini.textModel,
            String(ctx.lastUserText),
            ctx.store.brands(),
            VRSTE_PROIZVODA,
            ZADNJI_KONTEKST.get(ctx.callId)?.upit ?? '',
          );
        }
      }
      if (namjera) {
        const imaVrstuURezultatu =
          !namjera.vrsta ||
          rows.some((r) => fold(r.title).includes(fold(namjera!.vrsta!).slice(0, 5)));
        const imaBrendURezultatu =
          !namjera.brend || rows.some((r) => fold(r.title).includes(fold(namjera!.brend!)));
        if (!imaVrstuURezultatu || !imaBrendURezultatu || rows.length === 0) {
          const upit2 =
            [namjera.brend ?? '', namjera.vrsta ?? ''].join(' ').trim() || query;
          let novi = ctx.store.searchProducts({ query: upit2, limit: 16 });
          // Zadrži samo pravu VRSTU (krevet nije „korpa za mačke" ni „krevetić za bebe"
          // ako kupac traži krevet sa ladicama).
          if (namjera.vrsta) {
            const korenV = fold(namjera.vrsta).slice(0, 5);
            const bezKucnih = novi.filter(
              (r) => !/(mack|pas|ljubimac|korpa za|akvarij|ptic)/i.test(fold(r.title)),
            );
            const ista = bezKucnih.filter((r) => fold(r.title).includes(korenV));
            if (ista.length >= 2) novi = ista;
            else if (bezKucnih.length >= 2) novi = bezKucnih;
          }
          // Ako je kupac pomenuo detalj („sa ladicama"), on ide na prvo mjesto.
          const detalj = fold(String(ctx.lastUserText ?? ''))
            .split(/\s+/)
            .find((w) => w.length >= 4 && /^(ladic|fiok|polic|nogar|naslon|točk|tock)/.test(w));
          if (detalj) {
            const korenD = detalj.slice(0, 5);
            novi = [...novi].sort((a, b) => {
              const ka = fold(a.title).includes(korenD) ? 1 : 0;
              const kb = fold(b.title).includes(korenD) ? 1 : 0;
              return kb - ka;
            });
          }
          if (namjera.boja) {
            const koren = fold(namjera.boja).slice(0, 4);
            const saBojom = novi.filter((r) => fold(r.title).includes(koren));
            if (saBojom.length > 0) novi = saBojom;
          }
          if (namjera.cijena) {
            const blizu = novi.filter(
              (r) => Math.abs(Number(r.price ?? 0) - namjera!.cijena!) < 1,
            );
            if (blizu.length > 0) novi = blizu;
          }
          if (novi.length > 0) {
            const spojeno = new Map<string, (typeof rows)[number]>();
            for (const r of [...novi, ...rows]) spojeno.set(r.handle, r);
            rows = [...spojeno.values()];
            sigurnost = 'visoka';
            log.info(
              `Razumijevanje: "${String(ctx.lastUserText).slice(0, 60)}" -> ${upit2} (${rows.length}).`,
            );
          }
        }
        // Prvo ono što odgovara RAZUMIJEVANJU (kupac traži krevet -> kreveti prvi).
        if (namjera.vrsta) {
          const korenV = fold(namjera.vrsta).slice(0, 5);
          rows = [...rows].sort((a, b) => {
            const ka = fold(a.title).includes(korenV) ? 1 : 0;
            const kb = fold(b.title).includes(korenV) ? 1 : 0;
            if (ka !== kb) return kb - ka;
            return (b.available ?? 0) - (a.available ?? 0);
          });
        }
        // Boja i cijena važe i kad je pretraga sama nešto našla.
        if (namjera.boja) {
          const koren = fold(namjera.boja).slice(0, 4);
          const saBojom = rows.filter((r) => fold(r.title).includes(koren));
          if (saBojom.length > 0) rows = saBojom;
        }
      }

      // --- ZAVRŠNA PROVJERA: DA LI REZULTATI SADRŽE ONO ŠTO JE KUPAC REKAO? ---
      // Ako nijedan rezultat ne sadrži neku bitnu riječ iz upita (obično BREND),
      // pretražujemo CIJELI katalog po korijenima riječi. Tako nijedan artikal
      // koji stvarno postoji ne može biti promašen zbog FTS-a.
      const bitneRijeci = rijeciUpita.filter(
        (t) => t.length >= 4 && porodica(t) === null && !KORIJENI_BOJA.some((b) => fold(t).startsWith(b)),
      );
      const imaSveBitne = bitneRijeci.every((t) =>
        rows.some((r) => {
          const n = fold(r.title);
          return [t, ...varijante(normalizuj(t))].some((v) => n.includes(fold(v).slice(0, 5)));
        }),
      );
      // Jedna obična riječ („okrugla") nije dovoljna da pokrene pretragu cijelog
      // kataloga — inače izbaci LED lampe za „klub sto dva okrugla".
      const jednaRijecDovoljna = bitneRijeci.length === 1 && (rows.length === 0 || imaSveBitne === false);
      if (
        bitneRijeci.length > 0 &&
        (!imaSveBitne || rows.length === 0) &&
        (bitneRijeci.length >= 2 || jednaRijecDovoljna)
      ) {
        const kandidati = ctx.store.katalogPretraga(
          [...bitneRijeci, ...rijeciUpita].flatMap((t) => [t, ...varijante(normalizuj(t))]),
          60,
        );
        const skorK = (naslov: string): number => {
          const n = fold(naslov);
          return bitneRijeci.filter((t) =>
            [t, ...varijante(normalizuj(t))].some((v) => n.includes(fold(v).slice(0, 5))),
          ).length;
        };
        const ocijenjeni = kandidati
          .map((r) => ({ r, s: skorK(r.title) }))
          .filter((o) => o.s > 0);
        const najbolji = Math.max(0, ...ocijenjeni.map((o) => o.s));
        // Prihvati samo jake pogotke: sve bitne riječi, ili bar jedna ako je jedina.
        const jaki = ocijenjeni
          .filter((o) => o.s === najbolji && (bitneRijeci.length === 1 || o.s >= 2 || najbolji >= 2))
          .map((o) => o.r)
          // Kad je samo jedna riječ, prihvati je samo ako je RIJETKA (brend),
          // a ne opisna riječ koju ima 50 proizvoda.
          .filter((r) => (bitneRijeci.length === 1 ? kandidati.length <= 8 : true));
        if (jaki.length > 0) {
          const spojeno = new Map<string, (typeof rows)[number]>();
          for (const r of [...jaki, ...rows]) spojeno.set(r.handle, r);
          rows = [...spojeno.values()];
          sigurnost = 'visoka';
          log.info(
            `Katalog pretraga: "${query}" -> ${jaki.length} pogodaka (bitne: ${bitneRijeci.join(', ')}).`,
          );
        }
      }

      // ZAPAMTI ŠTA JE KUPAC TRAŽIO — za sljedeći nastavak razgovora.
      if (rows.length > 0) {
        ZADNJI_KONTEKST.set(ctx.callId, { upit: query, naslovi: rows.slice(0, 5).map((r) => r.title) });
      }

      if (rows.length === 0) {
        // PAMETAN IZLAZ IZ ĆORSOKAKA — ostani prodavac, ne prekidaj razgovor.
        const kandidati = ctx.store.najblizi(rijeciUpitaBezBrojeva(sirovUpit), 5);
        const kategorijePonuda = ctx.store
          .kategorije(8)
          .filter((k) => k.dostupno > 0)
          .map((k) => `${k.vrsta} (${k.dostupno} dostupno)`);
        result = {
          pronadeno: 0,
          upit: query,
          ...(kandidati.length > 0
            ? {
                slicno: true,
                proizvodi: kandidati.map((r) => ({
                  naziv: r.title,
                  cijena: formatPrice(r.price, 'BAM'),
                  cijena_izgovor: cijenaRijecima(r.price),
                  dostupno: r.available === 1 ? 'da' : 'trenutno nije na stanju',
                })),
                uputa_slicno:
                  'Nema tačnog naziva, ali imamo slično. NE reci „nemamo". Reci šta imamo (naziv + cijena) i pitaj: ' +
                  '„Da li Vam to odgovara ili tražite nešto drugo?"',
              }
            : { ponuda_kategorije: kategorijePonuda }),
          poruka:
            'Nema rezultata za upit. Nemoj prekidati razgovor i nemoj reći samo „ne razumijem". ' +
            'Pitaj kupca JEDNO kratko pitanje i pomozi mu: „Tražite li stolicu, sto, ormar, krevet ili nešto drugo?" ' +
            'Ako i dalje nije jasno, ponudi: „Mogu li Vas spojiti sa kolegom koji će Vam tačno pomoći?"',
          ...(odbaceno > 0
            ? {
                odbaceno_nerelеvantno: odbaceno,
                upozorenje:
                  'Postoje proizvodi sa sličnim riječima, ali NIJEDAN nije artikal koji kupac traži. ' +
                  'NE govori o njima kao da su to ti artikli. Reci da tog artikla nema u ponudi.',
              }
            : {}),
        };
      } else {
        result = {
          pronadeno: rows.length,
          upit: query,
          izvor: 'javna ponuda giga.ba',
          sigurnost,
          ...(namjera
            ? {
                razumijevanje: namjera.tumacenje || `${namjera.vrsta ?? ''} ${namjera.brend ?? ''}`.trim(),
                uputa_razumijevanje:
                  'Provjeri da li si dobro razumjela: ako nisi sigurna, pitaj kupca kratko „Tražite li ' +
                  (namjera.tumacenje || 'to') +
                  '?" pa tek onda nabrajaj. Nikad ne reci da nema ako lista nije prazna.',
              }
            : {}),
          ...(cijenaFilter
            ? {
                cijena_filter:
                  cijenaFilter.vrsta === 'tacno'
                    ? 'oko ' + cijenaFilter.vrijednost + ' KM'
                    : cijenaFilter.vrsta === 'raspon'
                      ? 'od ' + cijenaFilter.vrijednost + ' do ' + (cijenaFilter.do ?? '') + ' KM'
                      : 'do ' + cijenaFilter.vrijednost + ' KM',
                samo_ta_cijena:
                  cijenaFilter.vrsta === 'tacno' ? cijenaFilter.vrijednost : undefined,
                uputa_cijena:
                  (cijenaFilter.vrsta === 'tacno'
                    ? 'Kupac je tražio TAČNO ' +
                      cijenaFilter.vrijednost +
                      ' KM. NABROJ SAMO modele sa tom cijenom (naziv + cijena). NE nabrajaj jeftinije ni skuplje, ' +
                      'osim ako kupac pita. '
                    : cijenaFilter.vrsta === 'raspon'
                      ? 'Kupac je tražio RASPON od ' + cijenaFilter.vrijednost + ' do ' + (cijenaFilter.do ?? '') + ' KM. '
                      : '') +
                  'Cijene navodi TAČNO kako pišu. Ako je neki artikal malo iznad tražene cijene, ' +
                  'reci koliko tačno košta. Nikad ne reci da nema po toj cijeni ako lista nije prazna.',
              }
            : {}),
          dostupnih,
          nedostupnih,
          // NIŠTA NIJE NA STANJU → ponudi dostupne alternative iz iste vrste.
          ...(dostupnih === 0
            ? (() => {
                // Vrstu uzmi iz upita, a ako je nema — iz prvog nađenog artikla
                // (kupac kaže samo brend „zen", a ZEN je noćni ormarić).
                const vrsta =
                  porodica(queryPor)?.naziv ?? porodica(rows[0]?.title ?? '')?.naziv ?? null;
                if (!vrsta) return {};
                const alt = clanoviPorodice(vrsta)
                  .flatMap((t) => ctx.store.searchProducts({ query: t, limit: 8 }))
                  .filter((r) => r.available === 1)
                  .filter((r) => porodice(r.title).has(vrsta))
                  .slice(0, 3)
                  .map((r) => ({
                    naziv: r.title,
                    cijena: formatPrice(r.price, 'BAM'),
                    cijena_izgovor: cijenaRijecima(r.price),
                  }));
                return alt.length
                  ? {
                      alternative: alt,
                      uputa_alternative:
                        'Traženi model NIJE na stanju. Reci to odmah i kratko (bez okolišanja), pa odmah ponudi ' +
                        'dostupne alternative iz polja alternative (naziv + cijena).',
                    }
                  : {};
              })()
            : {}),
          ...(velicina
            ? velicinaNadena
              ? { velicina_trazena: velicina, velicina_potvrdjena: true }
              : {
                  velicina_nije_nadena: velicina,
                  dostupne_velicine: [
                    ...new Set(
                      rows
                        .map((r) => r.title.match(/(\d+(?:[.,]\d+)?)\s*(?:m|met|metra|cm)\b/i)?.[1])
                        .filter((x): x is string => Boolean(x)),
                    ),
                  ],
                  uputa_velicina:
                    'Nema tačno te veličine. Reci koje veličine imamo (dostupne_velicine) i pitaj koja odgovara.',
                }
            : {}),
          ...(nedostupnih > 0
            ? {
                uputa_dostupnost:
                  'NABROJ SVE dostupne artikle iz rezultata (do 5), svaki sa dimenzijom i cijenom, u jednoj rečenici. ' +
                  'Na kraju JEDNOM rečenicom reci koje dimenzije/modeli trenutno nisu na stanju. ' +
                  'Nikad ne preskači dostupan artikal i nikad ne nabrajaj nedostupne prve.',
              }
            : {}),
          ...(bestPoNazivu.length > 0
            ? {
                naziv_potvrdjen: true,
                najblizi_poklapanju: bestPoNazivu.map((r) => r.title),
                uputa_potvrdjeno:
                  'Kupac je rekao dovoljno da ga prepoznamo — NE pitaj „na koji mislite". ' +
                  'Ako je jedan artikal u pitanju, reci njegov naziv, cijenu i da li je dostupan. ' +
                  'Ako ih je više (boje/dimenzije), nabroji ih i pitaj samo boju ili dimenziju.',
              }
            : {}),
          ...(nedostaje.length && !predlogSlicnog
            ? {
                rijeci_bez_poklapanja: nedostaje,
                // Artikli JESU te vrste, samo ne možemo potvrditi detalj (broj ladica,
                // boja, dimenzija). Tada se NE smije reći „nemamo taj proizvod".
                nije_potvrdjeno: nedostaje,
                uputa_imenovanje:
                  'Ovi artikli SU vrsta koju kupac traži, ali nijedan naziv ne potvrđuje: ' +
                  nedostaje.join(', ') +
                  '. NIKADA ne reci nemamo taj proizvod i NIKADA ne reci „proizvod nemamo na stanju". ' +
                  'Reci da ih imamo, navedi dva-tri najbliža i pitaj na koji tačno misli.',
              }
            : {}),
          ...(rows.length > 1
            ? {
                upozorenje_imenovanje:
                  'Svaki red je ZASEBAN proizvod. Naziv i cijenu uzimaj iz ISTOG reda i prepiši naziv ' +
                  'znak po znak. Nikada ne spajaj riječi iz dva reda i ne pripisuj brend iz jednog reda drugom.',
              }
            : {}),
          ...(sigurnost === 'niska'
            ? {
                upozorenje_sigurnost:
                  'Poklapanje je slabo. Pitaj kupca da ponovi ili precizira naziv prije nego navedeš cijenu.',
              }
            : {}),
          ...(() => {
            if (!zelisUkupno()) return {};
            // Server sam obračuna UKUPNO iz kupčeve rečenice — model ne mora ni da
            // pozove alat, a i ako ga pozove, ovdje već ima tačan broj.
            const obracun = obracunajIzRecenice(String(ctx.lastUserText ?? ''), rows, ctx.callId);
            return {
              obavezno_sljedece: 'izracunaj_ukupno',
              uputa:
                'Kupac je pitao UKUPNU cijenu. Ako je polje ukupno_km popunjeno — izgovori TO (ukupno_izgovor). ' +
                'Ako nije, pozovi alat izracunaj_ukupno pa izgovori njegov iznos. Ne pitaj kupca da li da obračunaš.',
              ...(obracun
                ? {
                    ukupno_km: obracun.ukupno_km,
                    ukupno_izgovor: cijenaRijecima(obracun.ukupno_km),
                    popust_ukupno_km: obracun.popust_ukupno_km,
                    popust_ukupno_izgovor: cijenaRijecima(obracun.popust_ukupno_km),
                    stavke_obracuna: obracun.stavke,
                  }
                : {}),
            };
          })(),
          ...(mjereNadene.length
            ? { mjere_trazene: mjereNadene.map(String), mjere_potvrdjene: true }
            : {}),
          ...(dostupneMjere.length
            ? {
                mjere_nisu_nadene: mjere.map(String),
                dostupne_mjere: dostupneMjere,
                uputa_mjere:
                  'Nema artikla tačno tih mjera. Reci koje mjere imamo (dostupne_mjere) i pitaj da li mu odgovara — ' +
                  'ne reci samo da nema.',
              }
            : {}),
          ...(predlogSlicnog
            ? {
                slicno: true,
                napomena:
                  'OVAJ ARTIKAL NIJE TAČNO ONO ŠTO KUPAC TRAŽI. To su najbliži artikli iz ponude. ' +
                  'Ponudi ih jasno kao SLIČNO („nemamo baš to, ali imamo..."), nikada ne tvrdi da je to traženi artikal, ' +
                  'i ne navodi cijenu kao da je njegova. Ako kupac ne prepoznaje nijedan, pitaj ga za vrstu, boju ili dimenziju.',
              }
            : {}),
          ...(fuzzyUsed
            ? {
                priblizno: true,
                napomena:
                  'Rezultati su Približni — nađeni po sličnosti naziva, a ne tačnim poklapanjem. ' +
                  'Ako kupac traži konkretan model koji nije na listi, NE tvrdi da ga imamo: reci da tog modela nema u ponudi ' +
                  'i, ako pomaže, ponudi najbliže što imamo (uz jasnu napomenu da je slično, ne isto).',
              }
            : {}),
          // Kad kupac pita za VRSTU bez detalja („imate li jelke"), vrati sve što ima
          // (do 10) da ih asistentica može izlistati, a ne samo prva dva.
          ...(rows.length > 2 && tokeniUpita(query).length <= 2
            ? { sve_vrste: true }
            : {}),
          // Ako su u rezultatu slični nazivi (CHADO/CHAHO), model MORA pitati kupca.
          ...(() => {
            const slicni = nadjiSlicneNazive(rows);
            return slicni.length > 0
              ? {
                  slicni_nazivi: slicni,
                  potrebna_potvrda:
                    'U rezultatima su slični nazivi: ' +
                    slicni.map((p) => `${p.a} / ${p.b}`).join(', ') +
                    '. NE biraj sam. Pitaj kupca: „Mislite li na ' +
                    slicni[0]!.a +
                    ' ili na ' +
                    slicni[0]!.b +
                    '?" pa nastavi sa onim što potvrdi.',
                }
              : {};
          })(),
          // SAŽETA LISTA ZA DIKTIRANJE — sve varijante sa mjerom, cijenom i stanjem.
          // Model je znao preskočiti dostupne artikle; ovako mu je lista pred nosom.
          ...(rows.length > 1
            ? {
                lista_sve: rows.slice(0, 10).map((r) => ({
                  dimenzija: r.dims || (r.title.match(/\d+(?:[.,]\d+)?\s*[xX×]\s*\d+(?:[.,]\d+)?/) ?? [''])[0],
                  boja: nadjiBoje(r.title)[0] ?? null,
                  naziv: r.title,
                  cijena: formatPrice(r.price, r.currency),
                  cijena_izgovor: cijenaRijecima(r.price),
                  dostupno: r.available === 1 ? 'da' : 'nije na stanju',
                })),
                uputa_lista:
                  'Kad kupac pita koje dimenzije/modeli postoje: IZDIKTIRAJ SVE REDOM iz lista_sve — mjeru i cijenu, ' +
                  'a za nedostupne reci samo „trenutno nije na stanju". NE preskači nijedan red.',
              }
            : {}),
          proizvodi: rows.slice(0, 10).map((r) => {
            const vs = parseVariants(r.variants);
            const dostupne = vs.filter((v) => v.dostupno === 1);
            const dims = r.dims ?? [...new Set(vs.map((v) => v.dimenzija).filter(Boolean))].join(', ');
            // BOJE SAMO IZ NAZIVA I VARIJANTI. Iz opisa se NE uzimaju: kod setova
            // opis pominje boju stolice, pa je stol dobijao boju koju nema.
            const boje = [...new Set([...vs.map((v) => v.boja).filter((b): b is string => !!b), ...nadjiBoje(r.title)])];
            return {
              naziv: r.title,
              brend: r.vendor,
              kategorija: r.product_type,
              cijena: formatPrice(r.price, r.currency),
              // kako se cijena izgovara (model OVO čita naglas, ne cifre)
              cijena_izgovor: cijenaRijecima(r.price),
              dostupno: r.available === 1 ? 'da' : 'trenutno nije dostupno',
              // DOSTUPNOST po varijanti — obavezno prenijeti kupcu
              ...(vs.length > 1
                ? {
                    varijanti: vs.length,
                    dostupnih_varijanti: dostupne.length,
                    dostupne_varijante: dostupne.slice(0, 6).map((v) => v.naziv),
                    nedostupne_varijante: vs
                      .filter((v) => v.dostupno !== 1)
                      .slice(0, 6)
                      .map((v) => v.naziv),
                  }
                : {}),
              ...(dims ? { dimenzije: dims, dimenzije_izgovor: dimenzijeRijecima(dims) } : {}),
              // BOJE: samo ono što piše u nazivu ovog proizvoda.
              // 19.12.2026: „sve boje modela" je miješalo boje stolica iz SETOVA
              // (stol je „dobio" plavu, sivu i smeđu koju nikad nije imao).
              boje,
              // Set uz artikal — kupcu ponudi i kompletniji paket
              ...((() => {
                const setovi = nadjiSetove(ctx.store, r.title);
                return setovi.length
                  ? {
                      kompleti_setovi: setovi,
                      uputa_set: 'Ovaj artikal postoji i u setu. Ponudi kupcu set kao opciju (naziv i cijena).',
                    }
                  : {};
              })()),
              ...(boje.length === 0
                ? {
                    napomena_boje:
                      'Boja nije navedena u nazivu ovog artikla. NE izmišljaj boju — reci da boja nije navedena ' +
                      'i ponudi da provjerimo kod kolege.',
                  }
                : {}),
              ...(nadjiMaterijal(r.title, r.description).length
                ? { materijal: nadjiMaterijal(r.title, r.description).join(', ') }
                : {}),
              // prva rečenica opisa — da AI može dati i kontekst, ne samo cijenu
              ...(r.description
                ? { kratki_opis: r.description.split(/(?<=[.!?])\s/)[0]?.slice(0, 200) ?? '' }
                : {}),
              link: r.product_url,
              handle: r.handle,
            };
          }),
        };
      }

      // DVOJNIK BRENDA U UPITU: „chado" može biti CHADO ili CHAHO — pitaj kupca.
      const bliznaci = nazivPotvrdjen ? [] : bliznaciBrendova(ctx.store, rijeciUpita);
      if (bliznaci.length > 0) {
        result.slicni_nazivi = bliznaci;
        result.potrebna_potvrda =
          'Kupac je rekao naziv koji liči na DVA različita proizvoda: ' +
          bliznaci.map((p) => `${p.a} / ${p.b}`).join(', ') +
          '. NE biraj sam. Pitaj: „Mislite li na ' +
          bliznaci[0]!.a +
          ' ili na ' +
          bliznaci[0]!.b +
          '?"';
      }
      break;
    }

    case 'detalji_proizvoda': {
      const id = String(args.identifikator ?? '').trim();
      const row =
        ctx.store.getProduct({ handle: id }) ??
        ctx.store.getProduct({ sku: id }) ??
        ctx.store.getProduct({ title: id });
      if (!row) {
        result = {
          pronadeno: false,
          poruka:
            'Proizvod nije pronađen u javnoj ponudi giga.ba. Reci kupcu da nemaš potvrđenu informaciju i ponudi razgovor sa zaposlenikom.',
        };
      } else {
        const vs = parseVariants(row.variants);
        const dostupne = vs.filter((v) => v.dostupno === 1);
        const dimsList = [
          ...new Set([row.dims ?? '', ...vs.map((v) => v.dimenzija ?? '')].filter(Boolean)),
        ];
        // Boje samo iz naziva/varijanti — opis zna pominjati boju drugog artikla (set).
        const boje = [
          ...new Set([...vs.map((v) => v.boja).filter((b): b is string => !!b), ...nadjiBoje(row.title)]),
        ];
        const materijal = nadjiMaterijal(row.title, row.description);
        // Specifikacije iz opisa — često tu pišu dimenzije kojih nema u strukturiranim podacima.
        const spec = izvuciSpecifikacije(row.description ?? '', row.title);
        const dimsIzOpisa = [
          spec.dimenzije ||
            [spec.sirina, spec.dubina, spec.visina].filter(Boolean).join(' x ') ||
            '',
        ].filter(Boolean);
        const dimsKonacno = dimsList.length ? dimsList : dimsIzOpisa;

        zapamtiArtikle(ctx.callId, [{ title: row.title, price: row.price, handle: row.handle }]);
        result = {
          pronadeno: true,
          naziv: row.title,
          brend: row.vendor,
          kategorija: row.product_type,
          sifra: row.sku,
          cijena: formatPrice(row.price, row.currency),
          cijena_izgovor: cijenaRijecima(row.price),

          // DOSTUPNOST — uvijek prvo reci kupcu
          dostupno: row.available === 1 ? 'da' : 'trenutno nije dostupno',
          dostupnost_detaljno:
            vs.length > 1
              ? `${dostupne.length} od ${vs.length} varijanti dostupno`
              : row.available === 1
                ? 'dostupno'
                : 'nema na stanju',

          // SPECIFIKACIJE
          dimenzije: dimsKonacno.length ? dimsKonacno.join(', ') : 'nisu navedene u javnoj ponudi',
          dimenzije_izgovor: dimsKonacno.length ? dimenzijeRijecima(dimsKonacno.join(', ')) : null,
          izvor_dimenzija: dimsList.length ? 'strukturirani podaci' : dimsIzOpisa.length ? 'opis proizvoda' : null,
          boje: boje.length ? boje : 'nije navedeno',
          materijal: materijal.length ? materijal.join(', ') : 'nije navedeno',

          // SVE VARIJANTE sa cijenom i dostupnošću
          varijante: vs.map((v) => ({
            naziv: v.naziv,
            sifra: v.sku,
            dimenzija: v.dimenzija,
            boja: v.boja,
            cijena: formatPrice(v.cijena, row.currency),
            cijena_izgovor: cijenaRijecima(v.cijena),
            dostupno: v.dostupno === 1 ? 'da' : 'ne',
          })),

          // Specifikacije iz opisa (npr. „Materijal: MDF", „Dimenzije: 32x48 cm")
          specifikacije: spec,
          ...(Object.keys(spec).length === 0 && !dimsKonacno.length
            ? {
                napomena_o_podacima:
                  'Na izvoru (giga.ba) za ovaj proizvod nisu navedene dimenzije ni tehničke specifikacije. ' +
                  'Reci kupcu da tih podataka nema u ponudi — ne izmišljaj ih.',
              }
            : {}),
          opis: trim(row.description, 1200),
          link: row.product_url,
          azurirano_na_izvoru: row.source_updated_at,
        };
      }
      break;
    }

    case 'info_dostava': {
      const t = knowledge().topics?.dostava;
      result = t
        ? { tema: t.title, izvor: t.source_url, provjereno: t.fetched_at, cinjenice: t.facts }
        : { poruka: 'Nema podataka o dostavi.' };
      break;
    }

    case 'info_reklamacije': {
      const t = knowledge().topics?.reklamacije;
      const k = knowledge().topics?.kontakt;
      result = t
        ? {
            tema: t.title,
            izvor: t.source_url,
            provjereno: t.fetched_at,
            cinjenice: t.facts,
            kontakt: k?.facts ?? [],
          }
        : { poruka: 'Nema podataka o reklamacijama.' };
      break;
    }

    case 'prebaci_na_zaposlenika': {
      const reason = String(args.razlog ?? '').slice(0, 300);
      ctx.onTransferRequested(reason);
      ctx.store.addMessage(ctx.callId, 'system', `Zahtjev za zaposlenika: ${reason}`, 'prebaci_na_zaposlenika');
      result = {
        evidentirano: true,
        poruka:
          'Zahtjev je zabilježen. Prebacivanje poziva zaposleniku u ovoj fazi nije tehnički omogućeno, pa reci kupcu da će ga kolega kontaktirati.',
      };
      break;
    }

    default:
      result = { greska: `Nepoznat alat: ${name}` };
  }

  log.debug(`Alat ${name} izvršen za ${Date.now() - started} ms`);
  return result;
}
