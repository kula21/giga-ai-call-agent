
const STOP = new Set([
  'za', 'sa', 'i', 'od', 'u', 'na', 'je', 'li', 'do', 'iz', 'po', 'kod', 'da', 'ne',
  'koji', 'koja', 'koje', 'koju', 'kakav', 'kakva', 'koliko', 'kolika', 'imate', 'imas', 'ima',
  'treba', 'trebam', 'trebamo', 'zanima', 'moze', 'može', 'mogu', 'mislite', 'kosta', 'košta',
  'cijena', 'cijenu', 'cijene', 'kako', 'sta', 'šta', 'ovo', 'ovaj', 'ova', 'taj', 'ta',

  'jedan', 'jedna', 'jedno', 'komad', 'komada', 'molim', 'vas', 'vi', 'bih', 'bi', 'htio',
  'htjela', 'me', 'mi', 'se', 'ali', 'ili', 'pa', 'jos', 'još', 'samo', 'ko',
  'dobar', 'dan', 'hvala', 'molim', 'imate', 'li', 'postoji', 'postoje', 'ima', 'imate',
]);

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

export function tokeni(upit: string): string[] {
  const sirovi = fold(upit)
    .split(' ')
    .flatMap((t) => (/\d/.test(t) && /[x×*]/.test(t) ? tokeniDimenzija(t) : [t]))
    .filter((t) => t.length >= 2 && !STOP.has(t));
  return sirovi;
}

function rijeciTeksta(tekst: string): string[] {
  return fold(tekst).split(' ').filter(Boolean);
}

const SINONIMI: Record<string, string> = {
  fioka: 'ladica',
  fioke: 'ladica',
  fioku: 'ladica',
  fiokica: 'ladica',
  fiokice: 'ladica',
  ladice: 'ladica',
  ladici: 'ladica',
  ladica: 'ladica',
  ladies: 'ladica',
  ormarici: 'ormaric',
  ormarica: 'ormaric',
  ormaricu: 'ormaric',
  ormar: 'ormaric',
  ormara: 'ormaric',
  komode: 'komoda',
  komodu: 'komoda',
  komoda: 'komoda',
  stolice: 'stolica',
  stolicu: 'stolica',
  stolica: 'stolica',
  stolova: 'sto',
  stol: 'sto',
  stola: 'sto',
  tus: 'tus',
  tusu: 'tus',
  tusem: 'tus',
};

const EN_BS: Record<string, string> = {
  chair: 'stolica', chairs: 'stolica', seating: 'stolica',
  table: 'sto', tables: 'sto', desk: 'sto', desks: 'sto',
  bed: 'krevet', beds: 'krevet',
  wardrobe: 'ormaric', wardrobes: 'ormaric', closet: 'ormaric',
  cabinet: 'komoda', commode: 'komoda', dresser: 'komoda', drawers: 'komoda',
  shelf: 'polica', shelves: 'polica', shelving: 'polica',
  nightstand: 'nocni', nightstands: 'nocni',
  sofa: 'sofa', sofas: 'sofa', couch: 'sofa',
  armchair: 'fotelja', armchairs: 'fotelja',
  mattress: 'madrac', mattresses: 'madrac',
  carpet: 'tepih', rug: 'tepih', rugs: 'tepih',
  treadmill: 'traka', walking: 'traka',
  gaming: 'gaming', gamer: 'gaming', gamers: 'gaming',
  coffee: 'klub', dining: 'trpezarij', kitchen: 'kuhinja', bathroom: 'kupatilo',
  living: 'dnevni', shoe: 'cipelar', shoes: 'cipelar', stool: 'tabure', bench: 'klupa',
  sideboard: 'komoda', tv: 'tv',
  office: 'kancelarija',
  corner: 'ugao',
  garden: 'basta', outdoor: 'basta',
  kids: 'djeca', children: 'djeca', child: 'djeca',
  lamp: 'lampa', light: 'lampa',
  mirror: 'ogledalo',
  curtain: 'zavjesa', curtains: 'zavjesa',
  drawer: 'ladica',
  size: 'dimenzija', sizes: 'dimenzija', dimension: 'dimenzija', dimensions: 'dimenzija',
  colour: 'boja', color: 'boja', colors: 'boja',
  brown: 'smedja', gray: 'siva', grey: 'siva', white: 'bijela', black: 'crna',
  blue: 'plava', green: 'zelena', red: 'crvena', pink: 'roza', purple: 'ljubicasta',
};

const BROJEVI: Record<string, string> = {
  jedan: '1',
  jedna: '1',
  jedno: '1',
  dva: '2',
  dvije: '2',
  dve: '2',
  dvaju: '2',
  tri: '3',
  troje: '3',
  cetiri: '4',
  cetri: '4',
  pet: '5',
  sest: '6',
  sedam: '7',
  osam: '8',
  devet: '9',
  deset: '10',
};

export function normalizuj(t: string): string {
  const en = EN_BS[t] ?? t;
  const b = BROJEVI[en] ?? en;
  return SINONIMI[b] ?? b;
}

export function varijante(t: string): string[] {
  const out = new Set<string>([t]);
  if (t.length >= 4) {
    if (t.endsWith('e')) {
      out.add(t.slice(0, -1) + 'a');
      out.add(t.slice(0, -1));
    } else if (t.endsWith('i')) {
      out.add(t.slice(0, -1) + 'a');
      out.add(t.slice(0, -1) + 'e');
      out.add(t.slice(0, -1));
    } else if (t.endsWith('a')) {
      out.add(t.slice(0, -1) + 'e');
      out.add(t.slice(0, -1) + 'i');
      out.add(t.slice(0, -1));
      out.add(t.slice(0, -1) + 'o');
    } else if (t.endsWith('u')) {
      out.add(t.slice(0, -1) + 'a');
    } else if (t.endsWith('o')) {

      out.add(t.slice(0, -1) + 'a');
    }
  }
  return [...out];
}

export function tokeniDimenzija(t: string): string[] {
  return t.split(/[x×*]/i).filter((d) => d.length >= 1);
}

function poklapa(t: string, rijec: string): boolean {
  if (t === rijec) return true;
  if (t.length >= 5 && rijec.startsWith(t)) return true;
  if (rijec.length >= 5 && t.startsWith(rijec)) return true;

  if (t.length >= 5 && rijec.length >= 5 && t.slice(0, 5) === rijec.slice(0, 5)) return true;
  return false;
}

function bigrami(s: string): Set<string> {
  const b = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) b.add(s.slice(i, i + 2));
  return b;
}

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

export function ocjena(
  upit: string,
  naziv: string,
  tip?: string | null,
  priblizno = false,
): Ocjena {
  const t = tokeni(upit);
  if (t.length === 0) return { score: 1, matched: [], missing: [] };
  const rijeci = [...rijeciTeksta(naziv), ...rijeciTeksta(tip ?? '')].map(normalizuj);
  const matched: string[] = [];
  const missing: string[] = [];
  for (const tokRaw of t) {
    const tok = normalizuj(tokRaw);
    const hit = rijeci.some((r) => poklapa(tok, r) || (priblizno && dice(tok, r) >= 0.7));
    if (hit) matched.push(tok);
    else missing.push(tok);
  }
  return { score: matched.length / t.length, matched, missing };
}

export type Sigurnost = 'visoka' | 'srednja' | 'niska';

export interface RezultatFiltra<T> {
  rows: T[];

  odbaceno: number;
  sigurnost: Sigurnost;

  nedostaje: string[];
}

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

  keep.sort((a, b) => b.o.score - a.o.score || a.r.title.length - b.r.title.length);

  const best = keep[0]?.o.score ?? 0;
  const sigurnost: Sigurnost = best >= 0.85 ? 'visoka' : best >= 0.6 ? 'srednja' : 'niska';

  const matchedAll = new Set(keep.flatMap(({ o }) => o.matched).map(normalizuj));
  const nedostaje = [...new Set(t.map(normalizuj))].filter((x) => !matchedAll.has(x));

  return { rows: keep.map((k) => k.r), odbaceno: rows.length - keep.length, sigurnost, nedostaje };
}

const PORODICE: Record<string, string[]> = {
  traka: ['traka', 'trake', 'treadmill', 'walking', 'trcanje', 'trcanja', 'hodanje', 'hodanja', 'fitness'],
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
  kupatilo: ['tus', 'kada', 'lavabo', 'baterija', 'slavina', 'wc', 'vodokotlic'],

  ogledalo: ['ogledalo', 'ogledala', 'ogledalu', 'ogledalom', 'ogledalc', 'mirror'],
  tepih: ['tepih', 'tepison', 'staza', 'podmeta'],
  rasvjeta: ['lampa', 'luster', 'sijalica', 'rasvjeta', 'svjetiljka'],
  sezona: ['jelka', 'jelke', 'jelku', 'jelkica', 'bozicna', 'novogodisnja', 'kuglica', 'vijenac'],
  vanjsko: ['lezaljka', 'suncobran', 'resetka', 'rostilj'],
};

export interface Porodica {
  naziv: string;
  pozicija: number;
}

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

export function clanoviPorodice(naziv: string): string[] {
  return PORODICE[naziv] ?? [naziv];
}

export function porodice(tekst: string): Set<string> {
  const out = new Set<string>();
  for (const r of rijeciTeksta(tekst)) {
    for (const [naziv, clanovi] of Object.entries(PORODICE)) {
      if (clanovi.some((c) => r === c || (c.length >= 5 && r.startsWith(c)))) out.add(naziv);
    }
  }
  return out;
}

export function istaPorodica<T extends { title: string; product_type?: string | null }>(
  upit: string,
  rows: T[],
): { rows: T[]; odbaceno: number; trazena: string | null } {
  const zeljene = porodice(upit);
  if (zeljene.size === 0) return { rows, odbaceno: 0, trazena: null };

  const keep: T[] = [];
  let odbaceno = 0;
  for (const r of rows) {
    const p = porodice(r.title);

    const zajednicka = p.size === 0 || [...p].some((x) => zeljene.has(x));
    if (zajednicka) keep.push(r);
    else odbaceno++;
  }
  return { rows: keep, odbaceno, trazena: [...zeljene][0] ?? null };
}
