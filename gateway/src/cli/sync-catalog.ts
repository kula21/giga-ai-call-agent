/**
 * Ručna sinhronizacija javnog kataloga:  npm run catalog
 * (u gateway folderu) ili  bash scripts/sync-catalog.sh
 */
import { loadConfig } from '../config/index.ts';
import { Store } from '../store/db.ts';
import { syncCatalog } from '../products/gigaCatalog.ts';
import { logger } from '../util/logger.ts';

const log = logger('cli');
const cfg = loadConfig();
const store = new Store(cfg.dbPath);

const result = await syncCatalog(store, cfg.catalog);
const stats = store.catalogStats();

if (result.ok) {
  log.info(`Gotovo: ${stats.products} proizvoda, ${stats.categories} kategorija.`);
  const sample = store.listProducts(3);
  for (const p of sample) log.info(`  • ${p.title} — ${p.price ?? '?'} ${p.currency ?? ''} (${p.product_type ?? 'bez kategorije'})`);
} else {
  log.error(`Sinhronizacija nije uspjela: ${result.error}`);
  process.exitCode = 1;
}

store.close();
