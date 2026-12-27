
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

export async function syncCatalog(store: Store, cfg: GatewayConfig['catalog']): Promise<SyncResult> {
  const started = Date.now();
  const fetchedAt = new Date().toISOString();
  let total = 0;
  let pages = 0;
  const collected: ProductRow[] = [];

  const preuzmi = async (url: string): Promise<Response> => {
    let cekanje = 90000;
    for (let pokusaj = 1; pokusaj <= 10; pokusaj++) {
      const res = await fetch(url, {
        headers: { 'User-Agent': cfg.userAgent, Accept: 'application/json' },
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
      if (res.status !== 429 && res.status !== 503) return res;
      const retry = Number(res.headers.get('retry-after') ?? 0);
      const pauza = Math.max(cekanje, retry * 1000) + Math.floor(Math.random() * 800);
      log.warn(`giga.ba vratio ${res.status} (pokušaj ${pokusaj}/10) — čekam ${Math.round(pauza / 1000)} s.`);
      await sleep(pauza);
      cekanje = Math.min(cekanje * 2, 600000);
    }
    return fetch(url, {
      headers: { 'User-Agent': cfg.userAgent, Accept: 'application/json' },
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });
  };

  try {
    for (let page = 1; page <= cfg.maxPages; page++) {
      const url = `${cfg.baseUrl}${cfg.endpoint}?limit=${cfg.pageSize}&page=${page}`;
      log.info(`Preuzimam javni katalog: ${url}`);
      const res = await preuzmi(url);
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
      await sleep(8000 + Math.floor(Math.random() * 4000));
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

export function scheduleCatalogRefresh(store: Store, cfg: GatewayConfig): void {
  const minutes = cfg.catalog.refreshMinutes;
  if (!minutes || minutes <= 0) return;
  const intervalMs = Math.max(minutes, 5) * 60 * 1000;
  setInterval(() => {
    syncCatalog(store, cfg.catalog).catch((err) => log.error(`Refresh kataloga: ${String(err)}`));
  }, intervalMs).unref();
  log.info(`Automatsko osvježavanje kataloga: svakih ${Math.max(minutes, 5)} min.`);
}

export function formatPrice(price: number | null, currency: string | null): string {
  if (price === null || !Number.isFinite(price)) return 'cijena nije navedena';
  const formatted = price.toLocaleString('bs-BA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const unit = currency === 'BAM' || !currency ? 'KM' : currency;
  return `${formatted} ${unit}`;
}

interface SuggestProizvod {
  id: number;
  handle: string;
  title: string;
  price: string | number;
  available: boolean;
  body?: string;
  tags?: string[] | string;
  type?: string;
  vendor?: string;
  url?: string;
  image?: string;
  featured_image?: string;
}

async function preuzmiSajt(store: Store, cfg: GatewayConfig['catalog']): Promise<SyncResult> {
  const started = Date.now();
  const fetchedAt = new Date().toISOString();
  const ua =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

  try {
    const nadjeni = new Set<string>();
    for (let i = 1; i <= 6; i++) {
      const sm = await fetch(
        `${cfg.baseUrl}/sitemap_products_${i}.xml?from=1&to=999999999999`,
        { headers: { 'User-Agent': ua, Accept: 'application/xml' }, signal: AbortSignal.timeout(cfg.timeoutMs) },
      );
      if (!sm.ok) break;
      const xml = await sm.text();
      const deo = [...xml.matchAll(/\/products\/([a-z0-9-]+)/gi)].map((m) => m[1]!);
      if (deo.length === 0) break;
      for (const h of deo) nadjeni.add(h);
      await sleep(400);
    }
    const handles = [...nadjeni];
    if (handles.length === 0) throw new Error('sitemap je prazan');

    const imamo = store.productHandles();
    const novi = handles.filter((h) => !imamo.has(h));
    const nestali: string[] = [];
    log.info(
      `Sajt: ${handles.length} artikala, novih ${novi.length}, nestalih ${nestali.length}.`,
    );

    const dodati: ProductRow[] = [];
    for (const h of novi.slice(0, 80)) {
      const upit = h.replace(/-/g, ' ').split(' ').slice(0, 3).join(' ');
      const r = await fetch(
        `${cfg.baseUrl}/search/suggest.json?q=${encodeURIComponent(upit)}&resources%5Btype%5D=product&resources%5Blimit%5D=10`,
        { headers: { 'User-Agent': ua, Accept: 'application/json' }, signal: AbortSignal.timeout(cfg.timeoutMs) },
      );
      if (!r.ok) {
        log.warn(`Traženje artikla "${h}": HTTP ${r.status}`);
        continue;
      }
      const j = (await r.json()) as {
        resources?: { results?: { products?: SuggestProizvod[] } };
      };
      const p = (j.resources?.results?.products ?? []).find((x) => x.handle === h);
      if (!p) {
        log.warn(`Artikal "${h}" nije nađen preko pretrage sajta.`);
        continue;
      }
      const cijena = Number(p.price);
      dodati.push({
        external_id: String(p.id),
        handle: p.handle,
        title: p.title,
        vendor: p.vendor ?? null,
        product_type: p.type ?? null,
        tags: normalizeTags(p.tags) || null,
        description: htmlToText(p.body ?? null) || null,
        price: Number.isFinite(cijena) ? cijena : null,
        currency: Number.isFinite(cijena) ? 'BAM' : null,
        available: p.available ? 1 : 0,
        sku: null,
        image_url: p.image ?? p.featured_image ?? null,
        product_url: `${cfg.baseUrl}/products/${p.handle}`,
        source_url: `${cfg.baseUrl}/sitemap_products_1.xml`,
        source_updated_at: null,
        fetched_at: fetchedAt,
        variants: null,
        dims: extractDims(p.title) ?? null,
        option_names: null,
      });
      await sleep(1200);
    }

    if (dodati.length > 0) store.upsertProducts(dodati);
    const uklonjeno = 0;

    store.recordSync('ok', dodati.length, null);
    const msg = `Sajt: dodano ${dodati.length} novih, uklonjeno ${uklonjeno}`;
    log.info(msg);
    return {
      ok: true,
      products: dodati.length,
      pages: 1,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.error(`Sinhronezacija preko sajta nije uspjela: ${msg}`);
    return { ok: false, products: 0, pages: 0, durationMs: Date.now() - started, error: msg };
  }
}

export { preuzmiSajt as syncCatalogFromSite };
