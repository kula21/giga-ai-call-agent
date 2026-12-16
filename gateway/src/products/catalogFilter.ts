/**
 * FILTER KATALOGA — šta smije ići u bazu (Firebase / AI ponuda).
 *
 * Pravilo vlasnika: SAMO namještaj i kućne potrepštine.
 * NIKAKO: dijelovi za automobile, tehnika, kablovi, hard diskovi, računari,
 * telefoni, kamere, rasvjeta za auto, alati za auto, potrošni materijal za printere.
 *
 * Redoslijed provjere je namjerno ovakav:
 *   1. jaka TEH/AUTO oznaka  -> ODBACI (čak i ako naziv sadrži "komoda")
 *   2. kategorija na listi namještaja -> PRIHVATI
 *   3. naziv sadrži riječ namještaja  -> PRIHVATI
 *   4. sve ostalo -> ODBACI (sigurnije: bolje propustiti nego ubaciti tehniku)
 */

/** Jake oznake tehnike/auto dijelova — provjeravaju se PRVE. */
const TECH_AUTO = [
  // auto dijelovi i oprema
  'auto', 'automobil', 'vozil', 'blenda', 'zmigavac', 'žmigavac', 'spojler', 'retrovizor',
  'auspuh', 'felne', 'felna', 'guma ', 'pragovi', 'difuzor', 'branik', 'karoseri', 'tojota', 'toyota',
  'kia ', 'bmw', 'audi ', 'golf', 'passat', 'tablice', 'far ', 'farovi', 'obd', 'akumulator',
  'parking senzor', 'off road', 'led bar', 'led reflektor', 'volan', 'sjediste auto',
  'tuning', 'kamion', 'motocikl', 'skuter', 'prikolica', 'gepek', 'celjusti', 'amortizer',
  // računari i IT
  'racunar', 'računar', 'laptop', 'notebook', 'procesor', 'cpu', 'gpu', 'grafick', 'grafičk',
  'maticna', 'matična', 'ram memor', 'ssd', 'hdd', 'hard disk', 'memorij', 'usb', 'kuciste',
  'napajanje', 'napojna', 'monitor', 'tastatur', 'miš', 'mis za', 'podloga za mis', 'web kamera',
  'webcam', 'ip kamera', 'akciona kamera', 'dron', 'gps', 'tablet', 'mobitel', 'mobilni telefon',
  'telefon', 'smartwatch', 'pametni sat', 'printer', 'stampac', 'štampač', 'toner', 'ketridz',
  'mikrofon', 'zvucnik', 'zvučnik', 'slusalice', 'slušalice', 'soundbar', 'router', 'ruter',
  'modem', 'switch', 'ups', 'interfon', 'skener', 'shredder', 'unistavac', 'projektor',
  'dzojstik', 'joystick', 'konzol', 'volan za pc', 'fotoaparat', 'foto aparat', 'objektiv',
  'daljinski', 'punjac', 'punjač', 'adapter', 'kabal', 'kabl', 'konektor', 'produzni', 'mrezni',
  'mrežni', 'hdmi', 'wifi', 'bluetooth', 'fm transmitter', 'memorijska kartica', 'dvd', 'tv box',
  'televizor', 'televizor ', ' android', 'ios ', 'gaming pc', 'vodeno hladjenje', 'cooler',
  'ventilator za', 'termalna pasta', 'baterij', 'polarizovan',
  'nosac za tv', 'nosac stalak za tv', 'stalak za tv', 'tv nosac', 'nosac za monitor',
  'nosac za laptop', 'drzac za tablet',
  // rasvjeta koja nije kućna (auto/vanjska tehnička)
  'solarni led', 'reflektor sa senzorom', 'led reflektor',
];

/** Kategorije koje su sigurno namještaj / kućne potrepštine. */
const FURNITURE_CATEGORIES = [
  'komoda', 'komoda za tv', 'tv komoda', 'polica', 'police', 'metalna polica', 'ormar', 'ormaric',
  'ormarić', 'ladicar', 'noćni ormaric', 'noćni ormarić', 'cipler', 'cipelar', 'luster', 'plafonjera',
  'zidni sat', 'sat', 'ogledalo', 'dnevno ogledalo', 'trpezarijska stolica', 'trpezarijske stolice',
  'trpezarijski stol', 'trpezarijski set', 'trpezarijski setovi', 'stolica', 'stolice',
  'barske stolice', 'konferencijske stolice', 'kancelarijska stolica', 'stolica za gaming',
  'barstol', 'barski stol', 'klub stol', 'pomocni stol', 'radni stol', 'podesivi stolovi',
  'konzolni stol', 'event stol', 'pult', 'tabure', 'stol za sminkanje', 'stol za šminkanje',
  'fotelje', 'fotelja', 'dvosjed', 'trosjed', 'sofa', 'garnitura', 'vrtna garnitura',
  'vrtne stolice', 'vrtna stolica', 'vrtna ljuljacka', 'viseca ljuljacka', 'viseca lezaljka',
  'suncobrani', 'bočna tenda', 'bocna tenda', 'nadstresnica', 'nadstrešnica', 'merdevine',
  'krevet', 'krevetac', 'krevetić', 'ladica', 'kanta za smece', 'kanta za smeće',
  'okviri za slike', 'zidne obloge', 'pu zidne obloge',
  'tava', 'friteza', 'kuhalo', 'mikser', 'aparat za palacinke', 'rostilji', 'roštilji',
  'plinski rostilji', 'plinske grijalice', 'grijalica', 'pec ', 'pecnica',
  'sef za kljuceve', 'sef za ključeve', 'automat', 'automatski zatvarac vrata',
  'penjalica', 'penjalica za macke', 'krevet za macke', 'hranilice', 'igraonice', 'igralište',
  'dječije igralište', 'drveno igralište', 'dvorac na napuhavanje', 'trampolina', 'bazen',
  'dječiji stol', 'dječiji krevet', 'dječiji autic', 'dječiji romobili', 'dječiji tobogan',
  'baby bouncer', 'podloga za trening', 'traka za hodanje', 'staticno biciklo', 'step',
  'gym klupa', 'sprava', 'kućna teretana', 'kucna teretana', 'kucna sauna', 'kućna sauna',
  'fitness', 'tegovi', 'balans lopta', 'inverziona klupa', 'tronozac',
  'vanjski sudoper', 'vanjski radni stol', 'vanjski kuhinjski ormaric', 'vrtna ostava',
  'sklopivi stol', 'kamp stolica', 'sup stolica', 'podna obloga', 'tepih', 'deka',
  'ormaric za kupatilo', 'ormaric za ves masinu', 'zidna multifunkcionalna',
  'novogodisnje jelke', 'novogodišnje jelke', 'ukrasna lajsna', 'lajsna za vrata',
  'ostalo', 'kuhinjski pribor',
];

/** Riječi koje u nazivu označavaju namještaj / kućnu potrepštinu. */
const FURNITURE_WORDS = [
  'komoda', 'polica', 'police', 'ormar', 'ormaric', 'ormarić', 'ladicar', 'ladica', 'cipler',
  'stolica', 'stolic', 'stol', 'sto ', 'stola', 'tabure', 'fotelj', 'trosjed', 'dvosjed',
  'sofa', 'garnitura', 'krevet', 'krevetac', 'luster', 'plafonjer', 'ogledalo', 'sat ',
  'suncobran', 'tenda', 'lezaljka', 'ležaljka', 'ljuljacka', 'ljuljačka', 'merdevine',
  'tepih', 'deka', 'zavjesa', 'jastuk', 'posteljina', 'kanta za smece', 'kanta za smeće',
  'roštilj', 'rostilj', 'grijalica', 'tava', 'lonac', 'friteza', 'kuhalo', 'mikser',
  'tegovi', 'klupa', 'trampolina', 'bazen', 'sudoper', 'police za', 'vjesalica',
];

function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/č/g, 'c').replace(/ć/g, 'c').replace(/š/g, 's').replace(/ž/g, 'z').replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ClassifiableProduct {
  title: string;
  product_type: string | null;
  tags?: string | null;
}

export interface ClassifyResult {
  keep: boolean;
  reason: string;
}

/** Odluči da li proizvod pripada "namještaj i kućne potrepštine". */
export function classifyProduct(p: ClassifiableProduct): ClassifyResult {
  const title = norm(p.title);
  const cat = norm(p.product_type ?? '');
  const haystack = `${cat} ${title}`;

  // 1) tehnika/auto ima prioritet — odbacujemo čak i ako naziv sadrži "komoda"
  for (const bad of TECH_AUTO) {
    const b = norm(bad);
    // "auto" i sl. tražimo kao cijelu riječ da ne bismo pogodili "automatski"
    const re = new RegExp(`(^|[^a-z0-9])${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`);
    if (re.test(haystack)) return { keep: false, reason: `tehnika/auto: "${bad}"` };
  }

  // 2) kategorija je poznati namještaj
  for (const good of FURNITURE_CATEGORIES) {
    const g = norm(good);
    if (cat === g || cat.startsWith(`${g} `) || cat.startsWith(`${g}/`)) return { keep: true, reason: `kategorija: ${good}` };
  }

  // 3) naziv sadrži riječ namještaja
  for (const good of FURNITURE_WORDS) {
    const g = norm(good);
    if (title.includes(g)) return { keep: true, reason: `naziv: ${good}` };
  }

  // 4) sve ostalo — ne ide u bazu
  return { keep: false, reason: 'nije namještaj/kućna potrepština' };
}
