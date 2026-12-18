/**
 * Dijagnostika pretrage — pokazuje svaki korak filtera za dati upit.
 * Pokretanje: node --no-warnings --env-file-if-exists=.env gateway/src/cli/_probe-filter.ts "upit"
 */
import { Store } from '../store/db.ts';
import { filtriraj, istaPorodica, ocjena, tokeni, porodica } from '../products/relevance.ts';
import { PROJECT_ROOT } from '../config/index.ts';
import { join } from 'node:path';

const store = new Store(join(PROJECT_ROOT, 'data/giga-voice.db'));
const upit = process.argv[2] ?? 'ormar bijele boje tri ladice';

const tokeniUpita = tokeni(upit);
console.log(`upit: "${upit}"`);
console.log('riječi:', tokeniUpita.join(', '), '| porodica:', porodica(upit)?.naziv ?? '-');

const rows = store.searchProducts({ query: upit, limit: 10 });
console.log(`\nFTS (cijeli upit): ${rows.length}`);
for (const r of rows) {
  const o = ocjena(upit, r.title, r.product_type);
  console.log(`   ${o.score.toFixed(2)} [${o.matched.join(',')}] ${r.title.slice(0, 60)}`);
}

let kandidati = rows;
if (kandidati.length === 0) {
  console.log('\nFTS 0 — tražim po riječima…');
  const mapa = new Map<string, (typeof rows)[number]>();
  for (const t of tokeniUpita) {
    for (const r of store.searchProducts({ query: t, limit: 8 })) {
      if (!mapa.has(r.handle)) mapa.set(r.handle, r);
    }
  }
  kandidati = [...mapa.values()];
  console.log(`kandidati: ${kandidati.length}`);
  for (const r of kandidati.slice(0, 8)) {
    const o = ocjena(upit, r.title, r.product_type);
    console.log(`   ${o.score.toFixed(2)} [${o.matched.join(',')}] ${r.title.slice(0, 60)}`);
  }
}

const f = filtriraj(upit, kandidati);
console.log(`\nposlije relevantnosti: ${f.rows.length} (odbačeno ${f.odbaceno}, sigurnost ${f.sigurnost})`);
const p = istaPorodica(upit, f.rows);
console.log(`poslije porodice: ${p.rows.length} (odbačeno ${p.odbaceno}, tražena ${p.trazena})`);
for (const r of p.rows) console.log('   ✓', r.title.slice(0, 70));
