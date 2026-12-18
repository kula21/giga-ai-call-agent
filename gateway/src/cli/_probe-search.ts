/**
 * Probni upiti za pretragu — da vidimo šta alat vrati na opisne upite.
 * Pokretanje: node --no-warnings --env-file-if-exists=.env gateway/src/cli/_probe-search.ts
 */
import { Store } from '../store/db.ts';
import { executeTool } from '../gemini/tools.ts';
import { PROJECT_ROOT } from '../config/index.ts';
import { join } from 'node:path';

const store = new Store(join(PROJECT_ROOT, 'data/giga-voice.db'));
const ctx = {
  store,
  callId: 'probe',
  lastUserText: 'daj mi ormaric sa 3 ladice',
  countToolCall: () => {},
  onTransferRequested: () => {},
} as never;

const upiti = process.argv.slice(2);
for (const q of upiti.length ? upiti : ['ormaric sa 3 ladice', 'ormaric sa tri ladice']) {
  const r = (await executeTool('pretrazi_proizvode', { upit: q, limit: 4 }, ctx)) as {
    pronadeno?: number;
    slicno?: boolean;
    sigurnost?: string;
    rijeci_bez_poklapanja?: string[];
    proizvodi?: { naziv: string; dostupno: string }[];
  };
  console.log(`\n>>> "${q}"  pronadeno=${r.pronadeno}  slicno=${Boolean(r.slicno)}  sigurnost=${r.sigurnost}`);
  if (r.rijeci_bez_poklapanja?.length) console.log('    bez poklapanja:', r.rijeci_bez_poklapanja.join(', '));
  for (const p of (r.proizvodi ?? []).slice(0, 4)) console.log(`    - ${p.naziv}  [${p.dostupno}]`);
}
