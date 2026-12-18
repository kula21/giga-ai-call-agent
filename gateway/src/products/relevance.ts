/**
 * PROVJERA RELEVANTNOSTI — brani od toga da AI progovori o pogrešnom artiklu.
 *
 * Stvarni kvar (18.12.2026): kupac je tražio „traka za trčanje", a AI je rekao
 * „traka za trčanje Pulsar ormarić". Uzrok: FTS pretraga vrati „PULSAR ORMARICI
 * KOMODA POLICE" jer se poklopilo ime brenda „pulsar", a model spoji naziv iz
 * jednog reda sa riječima iz drugog.
 *
 * Rješenje je ovdje, a ne u uputstvu modelu: red koji ne odgovara upitu se
 * ODBACUJE prije nego što model uopšte vidi ponudu. Model ne može pogriješiti
 * sa artiklom koji mu nije ponuđen.
 */

/** Riječi koje ne nose značenje artikla (ne ulaze u ocjenu poklapanja). */
const STOP = new Set([
  'za', 'sa', 'i', 'od', 'u', 'na', 'je', 'li', 'do', 'iz', 'po', 'kod', 'da', 'ne',
  'koji', 'koja', 'koje', 'koju', 'kakav', 'kakva', 'koliko', 'kolika', 'imate', 'imas', 'ima',
  'treba', 'trebam', 'trebamo', 'zanima', 'moze', 'može', 'mogu', 'mislite', 'kosta', 'košta',
  'cijena', 'cijenu', 'cijene', 'kako', 'sta', 'šta', 'ovo', 'ovaj', 'ova', 'taj', 'ta', 'to',
  'jedan', 'jedna', 'jedno', 'komad', 'komada', 'molim', 'vas', 'vi', 'bih', 'bi', 'htio',
  'htjela', 'me', 'mi', 'se', 'ali', 'ili', 'pa', 'jos', 'još', 'samo', 'ko', 'sto', 'što',
  'dobar', 'dan', 'hvala', 'molim', 'imate', 'li', 'postoji', 'postoje', 'ima', 'imate',
]);

/** Mala slova, bez dijakritike, bez interpunkcije. */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Riječi upita koje nešto znače (bez stop-riječi, bez jednoslova). */
export function tokeni(upit: string): string[] {
  return fold(upit)
    .split(' ')
    .filter((t) => t.length >= 3 && !STOP.has(t));
}

function rijeciTeksta(tekst: string): string[] {
  return fold(tekst).split(' ').filter(Boolean);
}

/**
 * Poklapa li se riječ upita sa riječju naslova.
 * Dozvoljen je prefiks od 5 znakova, jer se nastavci mijenjaju:
 * „ormaric" ↔ „ormarici", „komod" ↔ „komoda", „trcanje" ↔ „trcanja".
 */
function poklapa(t: string, rijec: string): boolean {
  if (t === rijec) return true;
  if (t.length >= 5 && rijec.startsWith(t)) return true;
  if (rijec.length >= 5 && t.startsWith(rijec)) return true;
  return false;
}

/** Parovi slova — za mjerenje sličnosti dvije riječi. */
function bigrami(s: string): Set<string> {
  const b = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) b.add(s.slice(i, i + 2));
  return b;
}

/** Dice koeficijent: 1 = iste riječi, 0 = ništa zajedničko. */
function dice(a: string, b: string): number {
  if (a === b) return 1;
  const A = bigrami(a);
  const B = bigrami(b);
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return (2 * inter) / (A.size + B.size);
}

export interface Ocjena {
  score: number;
  matched: string[];
  missing: string[];
}

/** Koliko riječi upita postoji u naslovu (i tipu) proizvoda. */
export function ocjena(
  upit: string,
  naziv: string,
  tip?: string | null,
  priblizno = false,
): Ocjena {
  const t = tokeni(upit);
  if (t.length === 0) return { score: 1, matched: [], missing: [] };
  const rijeci = [...rijeciTeksta(naziv), ...rijeciTeksta(tip ?? '')];
  const matched: string[] = [];
  const missing: string[] = [];
  for (const tok of t) {
    const hit = rijeci.some((r) => poklapa(tok, r) || (priblizno && dice(tok, r) >= 0.7));
    if (hit) matched.push(tok);
    else missing.push(tok);
  }
  return { score: matched.length / t.length, matched, missing };
}

export type Sigurnost = 'visoka' | 'srednja' | 'niska';

export interface RezultatFiltra<T> {
  rows: T[];
  /** koliko je redova odbačeno kao nerеlevantno */
  odbaceno: number;
  sigurnost: Sigurnost;
  /** riječi iz upita koje nijedan zadržan red ne sadrži */
  nedostaje: string[];
}

/**
 * Zadrži samo proizvode koji stvarno odgovaraju upitu.
 *
 * Pravilo: red mora pogoditi NAJMANJE DVIJE riječi upita (ako upit ima dvije ili
 * više), ili sve riječi ako ih ima manje. Time „traka za trčanje pulsar" više ne
 * može vratiti „PULSAR ORMARICI" — pogođena je samo jedna riječ od tri.
 */
export function filtriraj<T extends { title: string; product_type?: string | null }>(
  upit: string,
  rows: T[],
  opcije: { priblizno?: boolean } = {},
): RezultatFiltra<T> {
  const t = tokeni(upit);
  if (t.length === 0 || rows.length === 0) {
    return { rows, odbaceno: 0, sigurnost: 'visoka', nedostaje: [] };
  }

  const potrebno = Math.min(2, t.length);
  const ocjene = rows.map((r) => ({
    r,
    o: ocjena(upit, r.title, r.product_type, opcije.priblizno === true),
  }));
  const keep = ocjene.filter(({ o }) => o.matched.length >= potrebno && o.score >= 0.5);

  // Sortiraj: bolje poklapanje ide prvo (FTS redoslijed nije uvijek najbolji).
  keep.sort((a, b) => b.o.score - a.o.score || a.r.title.length - b.r.title.length);

  const best = keep[0]?.o.score ?? 0;
  const sigurnost: Sigurnost = best >= 0.85 ? 'visoka' : best >= 0.6 ? 'srednja' : 'niska';

  const matchedAll = new Set(keep.flatMap(({ o }) => o.matched));
  const nedostaje = t.filter((x) => !matchedAll.has(x));

  return { rows: keep.map((k) => k.r), odbaceno: rows.length - keep.length, sigurnost, nedostaje };
}

// =============================================================================
// PORODICE ARTIKALA — druga tvrda brana.
//
// Ako kupac traži „traku", odgovor ne smije biti ormarić, čak i kad se poklopi
// brend ili neka druga riječ. Riječi su grupisane u porodice da se ne cijepa
// ono što je isto (ormar, ormarić, komoda, polica su ista porodica).
// =============================================================================

const PORODICE: Record<string, string[]> = {
  traka: ['traka', 'trake', 'treadmill', 'walking'],
  ormar: [
    'ormar', 'ormaric', 'ormari', 'komoda', 'komode', 'polica', 'police', 'garderoba',
    'plakar', 'vitrina', 'nocni', 'kredenac', 'konzola', 'fioka', 'ladica',
  ],
  sjediste: [
    'stolica', 'stolic', 'fotelja', 'sofa', 'kauc', 'ugaona', 'garnitura', 'klupa', 'tabure',
    'naslonjac', 'lezaj', 'trosjed', 'dvosed',
  ],
  sto: ['sto', 'stol', 'stolova', 'trpezarij', 'klub'],
  spavanje: ['krevet', 'krevetac', 'madrac', 'jastuk', 'posteljina', 'jorgan', 'prekrivac'],
  tehnika: [
    'masina', 'masinu', 'masine', 'frizider', 'sporet', 'aspirator', 'bojler', 'klima',
    'sudova', 'rerna', 'mikrotalas', 'susilica', 'zamrzivac', 'akumulator', 'baterij',
    'punjac', 'tester', 'alat', 'busilica', 'brusilica',
  ],
  kupatilo: ['tus', 'kada', 'lavabo', 'ogledalo', 'baterija', 'slavina', 'wc', 'vodokotlic'],
  tepih: ['tepih', 'tepison', 'staza', 'podmeta'],
  rasvjeta: ['lampa', 'luster', 'sijalica', 'rasvjeta', 'svjetiljka'],
  vanjsko: ['lezaljka', 'suncobran', 'resetka', 'rostilj'],
};

export interface Porodica {
  naziv: string;
  pozicija: number;
}

/** Kojoj porodici pripada tekst (prva pronađena riječ nosi porodicu). */
export function porodica(tekst: string): Porodica | null {
  const rijeci = rijeciTeksta(tekst);
  let best: Porodica | null = null;
  for (let i = 0; i < rijeci.length; i++) {
    const r = rijeci[i]!;
    for (const [naziv, clanovi] of Object.entries(PORODICE)) {
      if (clanovi.some((c) => r === c || (c.length >= 5 && r.startsWith(c)))) {
        if (!best || i < best.pozicija) best = { naziv, pozicija: i };
      }
    }
  }
  return best;
}

/**
 * Odbaci rezultate iz pogrešne porodice.
 * Vraća zadržane redove i koliko je odbačeno zbog pogrešne vrste artikla.
 */
export function istaPorodica<T extends { title: string; product_type?: string | null }>(
  upit: string,
  rows: T[],
): { rows: T[]; odbaceno: number; trazena: string | null } {
  const zeljena = porodica(upit);
  if (!zeljena) return { rows, odbaceno: 0, trazena: null };

  const keep: T[] = [];
  let odbaceno = 0;
  for (const r of rows) {
    const p = porodica(r.title);
    // Nepoznata porodica u naslovu: zadrži (naziv može biti opisan drugačije).
    if (!p || p.naziv === zeljena.naziv) keep.push(r);
    else odbaceno++;
  }
  return { rows: keep, odbaceno, trazena: zeljena.naziv };
}
