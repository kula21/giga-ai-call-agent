
import { Store } from '../store/db.ts';
import { executeTool } from '../gemini/tools.ts';
import { fold } from '../products/relevance.ts';
import { PROJECT_ROOT } from '../config/index.ts';
import { join } from 'node:path';

const store = new Store(join(PROJECT_ROOT, 'data/giga-voice.db'));
const ctx = { store, settings: () => ({}), countToolCall: () => {} } as never;

interface Slucaj {
  upit: string;

  mora: string | null;

  neSmi: string[];
}

const slucajevi: Slucaj[] = [

  { upit: 'traka za trčanje pulsar', mora: 'traka', neSmi: ['ormar'] },
  { upit: 'pulsar ormaric 102', mora: 'ormaric', neSmi: [] },
  { upit: 'traka za trcanje', mora: 'traka', neSmi: ['ormar'] },
  { upit: 'bijela komoda', mora: 'komoda', neSmi: [] },

  { upit: 'ves masina', mora: 'masin', neSmi: [] },
  { upit: 'pulsar', mora: 'pulsar', neSmi: [] },
  { upit: 'stride traka', mora: 'stride', neSmi: ['ormar'] },
  { upit: 'ormaric 153', mora: '153', neSmi: [] },
  { upit: 'zmijski akumulator 9000', mora: 'akumulator', neSmi: [] },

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
