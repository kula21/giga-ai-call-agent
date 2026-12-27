import { loadConfig } from '../config/index.ts';
import { Store } from '../store/db.ts';

const cfg = loadConfig();
const store = new Store(process.env.DB_PATH ?? '');

const UA = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json',
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface SuggestProduct {
  id: number;
  handle: string;
  title: string;
  price: string | number;
  available: boolean;
  body?: string;
  tags?: string[] | string;
  type?: string;
  vendor?: string;
  image?: string;
  featured_image?: string;
}

function ocisti(html: string | undefined): string | null {
  if (!html) return null;
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 4000);
}

function normalizuj(t: string): string {
  return t
    .toUpperCase()
    .replace(/Č|Ć/g, 'C')
    .replace(/Š/g, 'S')
    .replace(/Ž/g, 'Z')
    .replace(/Đ/g, 'D')
    .replace(/\s+/g, ' ')
    .trim();
}

async function main(): Promise<void> {
  const db = store as unknown as { db: { prepare: (q: string) => { all: (...a: unknown[]) => unknown[] } } };
  void db;

  const sirovi = (store as unknown as { listOrphanTitles: () => string[] }).listOrphanTitles?.() ?? [];
  const naslovi = sirovi.length > 0 ? sirovi : [];
  console.log('naslova za povratak:', naslovi.length);
  if (naslovi.length === 0) return;

  let vraceno = 0;
  let index = 0;
  const RADNICI = 3;

  const radnik = async (): Promise<void> => {
    while (true) {
      const i = index++;
      if (i >= naslovi.length) return;
      const naslov = naslovi[i]!;
      try {
        const q = naslov.trim();
        const res = await fetch(
          `${cfg.catalog.baseUrl}/search/suggest.json?q=${encodeURIComponent(q)}&resources%5Btype%5D=product&resources%5Blimit%5D=10`,
          { headers: UA, signal: AbortSignal.timeout(15000) },
        );
        if (res.ok) {
          const j = (await res.json()) as {
            resources?: { results?: { products?: SuggestProduct[] } };
          };
          const cilj = normalizuj(naslov);
          const p = (j.resources?.results?.products ?? []).find(
            (x) => normalizuj(String(x.title ?? '')) === cilj,
          );
          if (p) {
            const cijena = Number(p.price);
            store.upsertProducts([
              {
                external_id: String(p.id),
                handle: p.handle,
                title: String(p.title ?? naslov),
                vendor: typeof p.vendor === 'string' ? p.vendor : null,
                product_type: typeof p.type === 'string' ? p.type : null,
                tags: Array.isArray(p.tags)
                  ? p.tags.join(', ')
                  : typeof p.tags === 'string'
                    ? p.tags
                    : null,
                description: ocisti(p.body),
                price: Number.isFinite(cijena) ? cijena : null,
                currency: Number.isFinite(cijena) ? 'BAM' : null,
                available: p.available ? 1 : 0,
                sku: null,
                image_url:
                  typeof p.image === 'string'
                    ? p.image
                    : typeof p.featured_image === 'string'
                      ? p.featured_image
                      : null,
                product_url: `${cfg.catalog.baseUrl}/products/${p.handle}`,
                source_url: `${cfg.catalog.baseUrl}/search/suggest.json`,
                source_updated_at: null,
                fetched_at: new Date().toISOString(),
                variants: null,
                dims: null,
                option_names: null,
              },
            ]);
            vraceno++;
          }
        }
      } catch {
        /* preskoci */
      }
      await sleep(450);
      if (vraceno > 0 && vraceno % 100 === 0) {
        console.log(`vraceno ${vraceno} (${i}/${naslovi.length})`);
      }
    }
  };

  await Promise.all(Array.from({ length: RADNICI }, () => radnik()));
  console.log(`GOTOVO: vraceno ${vraceno}, ukupno u bazi ${store.catalogStats().products}`);
}

void main();
