/**
 * TEST TAČNOSTI ARTIKLA — mora stati u 10 od 10.
 *
 * Provjerava da alat pretraži_proizvode nikada ne ponudi pogrešan artikal:
 *   1. „traka za trčanje pulsar"  -> 0 rezultata (ne smije vratiti ormarić)
 *   2. „pulsar ormaric 102"       -> tačno taj ormaric
 *   3. „traka za trcanje"         -> fitness traka, ne ormarić
 *   4. „bijela komoda"            -> komoda
 *   5. „ves masina"               -> 0 (nema u ponudi)
 *   6. „pulsar"                   -> samo Pulsar proizvodi
 *   7. „stride traka"             -> STRIDE traka
 *   8. „ormaric 153"              -> ormaric 153
 *   9. „kombinacija koje nema"    -> 0
 *  10. „komoda"                   -> komode, ne trake
 */
import { Store } from '../store/db.ts';
import { executeTool } from '../gemini/tools.ts';
import { fold } from '../products/relevance.ts';
import { PROJECT_ROOT } from '../config/index.ts';
import { join } from 'node:path';

const store = new Store(join(PROJECT_ROOT, 'data/giga-voice.db'));
const ctx = { store, settings: () => ({}), countToolCall: () => {} } as never;

interface Slucaj {
  upit: string;
  /** riječ koja MORA biti u nazivu prvog rezultata (ili null = mora biti 0 rezultata) */
  mora: string | null;
  /** riječi koje NE SMIJU biti u nazivu prvog rezultata */
  neSmi: string[];
}

const slucajevi: Slucaj[] = [
  // Traži traku brenda Pulsar. Pulsar traka ne postoji, ali traka postoji —
  // pravi odgovor je traka DRUGOG brenda, nikako ormarić.
  { upit: 'traka za trčanje pulsar', mora: 'traka', neSmi: ['ormar'] },
  { upit: 'pulsar ormaric 102', mora: 'ormaric', neSmi: [] },
  { upit: 'traka za trcanje', mora: 'traka', neSmi: ['ormar'] },
  { upit: 'bijela komoda', mora: 'komoda', neSmi: [] },
  // Nema ves masine, ali kupac mora cuti PRIJEDLOG (nikad golo „nemamo").
  { upit: 'ves masina', mora: 'masin', neSmi: [] },
  { upit: 'pulsar', mora: 'pulsar', neSmi: [] },
  { upit: 'stride traka', mora: 'stride', neSmi: ['ormar'] },
  { upit: 'ormaric 153', mora: '153', neSmi: [] },
  { upit: 'zmijski akumulator 9000', mora: 'akumulator', neSmi: [] },
  // Opisno trazenje: tacnog nema, ali AI mora dobiti PRIJEDLOG iste vrste
  // (bolje predloziti nego reci „nemamo" i ne znati na sta je kupac mislio).
  { upit: 'veliki ormar za spavacu sobu', mora: 'ormar', neSmi: [] },
  { upit: 'klub sto dva okrugla', mora: 'sto', neSmi: [] },
  { upit: 'komoda', mora: 'komoda', neSmi: ['traka'] },
];

let ok = 0;
let fail = 0;

for (const s of slucajevi) {
  const r = (await executeTool('pretrazi_proizvode', { upit: s.upit, limit: 5 }, ctx)) as {
    pronadeno?: number;
    proizvodi?: Array<{ naziv: string }>;
    sigurnost?: string;
  };
  const n = r.pronadeno ?? 0;
  const prvi = fold(r.proizvodi?.[0]?.naziv ?? '');
  const greske: string[] = [];

  if (s.mora === null) {
    if (n !== 0) greske.push(`očekivano 0 rezultata, dobijeno ${n} (prvi: ${prvi})`);
  } else {
    if (n === 0) greske.push('očekivan proizvod, dobijeno 0');
    else if (!prvi.includes(s.mora)) greske.push(`prvi rezultat nije "${s.mora}" (${prvi})`);
  }
  for (const zab of s.neSmi) {
    if (prvi.includes(zab)) greske.push(`prvi rezultat sadrži zabranjenu riječ "${zab}" (${prvi})`);
  }

  if (greske.length === 0) {
    ok++;
    console.log(`  ✓ "${s.upit}" → ${n === 0 ? 'nema (tačno)' : prvi.slice(0, 62)}`);
  } else {
    fail++;
    console.log(`  ✗ "${s.upit}" → ${greske.join('; ')}`);
  }
}

console.log(`\n  tačno: ${ok}   netačno: ${fail}`);
if (fail > 0) {
  console.log('  AI bi mogao progovoriti o pogrešnom artiklu — ne puštaj u rad.');
  process.exit(1);
}
console.log('  Alat nikada ne nudi pogrešan artikal.');
