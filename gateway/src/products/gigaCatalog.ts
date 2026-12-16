/**
 * Javni katalog giga.ba — ISKLJUČIVO javno dostupni podaci.
 *
 * giga.ba je Shopify storefront, pa koristimo njegov **javni JSON endpoint**
 * `/products.json` (i `/collections.json` za kategorije). To je dio javnog
 * storefront API-ja, dozvoljen robots.txt-om ("Allow: /" za proizvode) i
 * mnogo pouzdaniji od parsiranja HTML-a (nema lomljenja pri promjeni šablona).
 *
 * Pravila kojih se držimo (Faza 1):
 *  - sekvencijalni zahtjevi, pauza između stranica (nema paralelnog bombardovanja)
 *  - identifikujući User-Agent
 *  - timeout po zahtjevu
 *  - bilježimo source_url i fetched_at za SVAKI podatak
 *  - nikad ne izmišljamo polja koja ne postoje u odgovoru
 *
 * NIKAKO se ne koriste GigaHub, interne baze, 3CX ni narudžbe kupaca.
 */
import type { GatewayConfig } from '../config/index.ts';
import type { ProductRow, Store } from '../store/db.ts';
import { logger } from '../util/logger.ts';

const log = logger('catalog');

interface ShopifyVariant {
  id: number;
  title: string;
  sku: string | null;
  price: string;
  compare_at_price: string | null;
  available: boolean;
  grams?: number;
  option1?: string | null;
  option2?: string | null;
  option3?: string | null;
}

interface ShopifyOption {
  name: string;
  position: number;
  values: string[];
}

interface ShopifyImage {
  src: string;
}

interface ShopifyProduct {
  id: number;
  title: string;
  handle: string;
  body_html: string | null;
  vendor: string | null;
  product_type: string | null;
  tags: string[] | string | null;
  variants: ShopifyVariant[];
  options?: ShopifyOption[];
  images: ShopifyImage[];
  updated_at?: string;
  published_at?: string | null;
}

export interface SyncResult {
  ok: boolean;
  products: number;
  pages: number;
  durationMs: number;
  error?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** HTML -> čitljiv tekst (opis proizvoda zadržava smisao, ne tagove). */
export function htmlToText(html: string | null): string {
  if (!html) return '';
  let s = html;
  s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n');
  s = s.replace(/<li[^>]*>/gi, '- ');
  s = s.replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);
  s = s.replace(/[ \t\u00a0]+/g, ' ');
  s = s.replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

function decodeEntities(s: string): string {
  const map: Record<string, string> = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
    scaron: 'š', Scaron: 'Š', zcaron: 'ž', Zcaron: 'Ž', ccaron: 'č', Ccaron: 'Č',
    cacute: 'ć', Cacute: 'Ć', dstrok: 'đ', Dstrok: 'Đ',
  };
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, code: string) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      return String.fromCodePoint(parseInt(code.slice(2), 16));
    }
    if (code.startsWith('#')) return String.fromCodePoint(parseInt(code.slice(1), 10));
    return map[code] ?? m;
  });
}

function normalizeTags(tags: ShopifyProduct['tags']): string {
  if (!tags) return '';
  if (Array.isArray(tags)) return tags.join(', ');
  return String(tags);
}

const DIM_RE = /(\d{2,4})\s*[xX×*]\s*(\d{2,4})/;

/** Dimenzije iz naziva ili iz opcije varijante: "153 X 40" -> "153x40". */
function extractDims(...parts: (string | null | undefined)[]): string | null {
  const found = new Set<string>();
  for (const part of parts) {
    if (!part) continue;
    const m = DIM_RE.exec(part);
    if (m) found.add(`${m[1]}x${m[2]}`);
  }
  return found.size ? [...found].join(', ') : null;
}

function toRow(p: ShopifyProduct, cfg: GatewayConfig['catalog'], fetchedAt: string): ProductRow {
  const variants = Array.isArray(p.variants) ? p.variants : [];
  const prices = variants
    .map((v) => Number(v.price))
    .filter((n) => Number.isFinite(n) && n > 0);
  const price = prices.length ? Math.min(...prices) : null;
  const available = variants.some((v) => v.available);
  const sku = variants.find((v) => v.sku)?.sku ?? null;

  // Sve varijante sa svojom cijenom i DOSTUPNOŠĆU (boja, dimenzija, paket...).
  const optionNames = (p.options ?? []).map((o) => o.name).filter((n) => n && n !== 'Title');
  const variantRows = variants.map((v, i) => {
    const opts = [v.option1, v.option2, v.option3].filter(
      (x): x is string => !!x && x !== 'Default Title',
    );
    return {
      naziv:
        v.title && v.title !== 'Default Title'
          ? v.title
          : opts.join(' / ') || (variants.length === 1 ? 'standard' : `varijanta ${i + 1}`),
      sku: v.sku ?? null,
      cijena: Number.isFinite(Number(v.price)) ? Number(v.price) : null,
      dostupno: v.available ? 1 : 0,
      dimenzija: extractDims(...opts) ?? extractDims(v.title),
      boja: opts.find((o) => /bijel|crn|siv|smeđ|hrast|ora|bjel|krem|bež|plav|zelen|crven|zlat|sreb/i.test(o)) ?? null,
      opcije: opts,
    };
  });

  // Dimenzije: naziv -> varijante -> opis (opisi često imaju "Dimenzije: 153 x 40 cm").
  const text = htmlToText(p.body_html) ?? '';
  const dims =
    extractDims(p.title) ??
    extractDims(...variantRows.map((v) => v.dimenzija)) ??
    extractDims(...variantRows.flatMap((v) => v.opcije)) ??
    extractDims(text);

  return {
    external_id: String(p.id),
    handle: p.handle,
    title: p.title ?? '(bez naziva)',
    vendor: p.vendor ?? null,
    product_type: p.product_type ?? null,
    tags: normalizeTags(p.tags) || null,
    description: htmlToText(p.body_html) || null,
    price,
    // Shopify storefront valuta je KM (BAM); ne izmišljamo druge valute.
    currency: price !== null ? 'BAM' : null,
    available: available ? 1 : 0,
    sku,
    image_url: p.images?.[0]?.src ?? null,
    product_url: `${cfg.baseUrl}/products/${p.handle}`,
    source_url: `${cfg.baseUrl}${cfg.endpoint}`,
    source_updated_at: p.updated_at ?? null,
    fetched_at: fetchedAt,
    variants: variantRows.length ? JSON.stringify(variantRows) : null,
    dims,
    option_names: optionNames.length ? JSON.stringify(optionNames) : null,
  };
}

/**
 * Preuzme cijeli javni katalog i upiše ga u lokalnu bazu.
 * Namjerno sekvencijalno + pauza, da ne opterećujemo giga.ba.
 */
export async function syncCatalog(store: Store, cfg: GatewayConfig['catalog']): Promise<SyncResult> {
  const started = Date.now();
  const fetchedAt = new Date().toISOString();
  let total = 0;
  let pages = 0;
  const collected: ProductRow[] = [];

  try {
    for (let page = 1; page <= cfg.maxPages; page++) {
      const url = `${cfg.baseUrl}${cfg.endpoint}?limit=${cfg.pageSize}&page=${page}`;
      log.info(`Preuzimam javni katalog: ${url}`);
      const res = await fetch(url, {
        headers: {
          'User-Agent': cfg.userAgent,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText} na ${url}`);
      }
      const json = (await res.json()) as { products?: ShopifyProduct[] };
      const products = json.products ?? [];
      pages++;
      if (products.length === 0) break;

      for (const p of products) collected.push(toRow(p, cfg, fetchedAt));
      total += products.length;
      if (products.length < cfg.pageSize) break;
      await sleep(500); // pristojna pauza između stranica
    }

    if (collected.length === 0) {
      throw new Error('Katalog je prazan — provjeri GIGA_BASE_URL i endpoint.');
    }

    store.clearProducts();
    store.upsertProducts(collected);
    store.recordSync('ok', collected.length, null);
    const durationMs = Date.now() - started;
    log.info(`Katalog sinhronizovan: ${collected.length} proizvoda u ${pages} stranica (${durationMs} ms).`);
    return { ok: true, products: collected.length, pages, durationMs };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    store.recordSync('error', total, msg);
    log.error(`Sinhronizacija kataloga nije uspjela: ${msg}`);
    return { ok: false, products: total, pages, durationMs: Date.now() - started, error: msg };
  }
}

/** Koliko često osvježavati katalog (0 = samo ručno). */
export function scheduleCatalogRefresh(store: Store, cfg: GatewayConfig): void {
  const minutes = cfg.catalog.refreshMinutes;
  if (!minutes || minutes <= 0) return;
  const intervalMs = Math.max(minutes, 5) * 60 * 1000;
  setInterval(() => {
    syncCatalog(store, cfg.catalog).catch((err) => log.error(`Refresh kataloga: ${String(err)}`));
  }, intervalMs).unref();
  log.info(`Automatsko osvježavanje kataloga: svakih ${Math.max(minutes, 5)} min.`);
}

/** Formatiranje cijene za govor (KM = konvertibilna marka). */
export function formatPrice(price: number | null, currency: string | null): string {
  if (price === null || !Number.isFinite(price)) return 'cijena nije navedena';
  const formatted = price.toLocaleString('bs-BA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const unit = currency === 'BAM' || !currency ? 'KM' : currency;
  return `${formatted} ${unit}`;
}
