/**
 * Sync kataloga u Firebase Realtime Database.
 *
 * Pokretanje:
 *   wsl bash -lc "cd /mnt/e/giga-ai-voice && bash scripts/firebase-sync.sh"
 *
 * Šalje SAMO namještaj i kućne potrepštine (catalogFilter.ts).
 * Tehnika, auto dijelovi, kablovi, hard diskovi i sl. se preskaču.
 */

import { loadConfig } from '../config/index.ts';
import { Store } from '../store/db.ts';
import { classifyProduct } from '../products/catalogFilter.ts';
import {
  firebaseKey,
  pingRtdb,
  pushCatalogMeta,
  pushProducts,
  pushSettings,
  type RtdbProduct,
} from '../firebase/rtdb.ts';
import { logger } from '../util/logger.ts';

const log = logger('firebase-sync');

async function main(): Promise<void> {
  const cfg = loadConfig();
  if (!cfg.firebase.enabled || !cfg.firebase.databaseUrl) {
    log.error('Firebase nije uključen. Postavi FIREBASE_ENABLED=1 i FIREBASE_DATABASE_URL u .env');
    process.exitCode = 1;
    return;
  }

  const rtdb = { databaseUrl: cfg.firebase.databaseUrl, secret: cfg.firebase.secret || undefined };
  log.info(`Baza: ${cfg.firebase.databaseUrl}`);

  const health = await pingRtdb(rtdb);
  if (!health.ok) {
    log.error(`RTDB ne prima upis: ${health.detail}`);
    log.error('Provjeri Realtime Database pravila (Rules) — dozvoli pisanje.');
    process.exitCode = 1;
    return;
  }
  log.info(`Veza radi (${health.detail}).`);

  const store = new Store(cfg.dbPath);
  const rows = store.listProducts(100_000);
  const products: Record<string, RtdbProduct> = {};
  let kept = 0;
  let excluded = 0;
  const skippedTypes = new Map<string, number>();

  for (const r of rows) {
    const verdict = classifyProduct({ title: r.title, product_type: r.product_type });
    if (!verdict.keep) {
      excluded++;
      const key = r.product_type ?? '(bez kategorije)';
      skippedTypes.set(key, (skippedTypes.get(key) ?? 0) + 1);
      continue;
    }
    kept++;
    const key = firebaseKey(r.handle || r.title || `p${r.id}`);
    products[key] = {
      naziv: r.title,
      cijena: r.price ?? null,
      kategorija: r.product_type ?? '',
      brend: r.vendor ?? '',
      dostupno: Boolean(r.available),
      link: r.product_url,
      slika: r.image_url ?? '',
      opis: (r.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 400),
      izvor: r.source_url,
      azurirano: r.fetched_at,
    };
  }

  log.info(`Katalog: ${rows.length} proizvoda → namještaj ${kept}, preskočeno ${excluded}`);

  let lastPct = -1;
  const sent = await pushProducts(rtdb, products, 150, (done, total) => {
    const pct = Math.floor((done / total) * 100);
    if (pct >= lastPct + 20 || done === total) {
      lastPct = pct;
      log.info(`  poslano ${done}/${total} (${pct}%)`);
    }
  });

  await pushCatalogMeta(rtdb, {
    count: sent,
    source: rows[0]?.source_url ?? 'https://giga.ba/products.json',
    syncedAt: new Date().toISOString(),
    filter: 'samo namještaj i kućne potrepštine (bez tehnike i auto dijelova)',
    excluded,
  });

  const settings = store.getSettings();
  await pushSettings(rtdb, {
    name: settings.name ?? 'Giga AI asistentica',
    companyName: settings.companyName ?? 'Giga.ba',
    openingMessage: settings.openingMessage ?? '',
    voice: settings.voice ?? '',
    model: settings.model ?? '',
    language: settings.language ?? 'bs-BA',
  });

  log.info(`Gotovo: ${sent} proizvoda u /products, meta i postavke osvježeni.`);
  log.info(`Pregled: ${cfg.firebase.databaseUrl}/products.json`);
  store.close();
}

main().catch((e) => {
  log.error((e as Error).message);
  process.exitCode = 1;
});
