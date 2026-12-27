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

function norm(t: string): string {
  return t
    .toUpperCase()
    .replace(/Č|Ć/g, 'C')
    .replace(/Š/g, 'S')
    .replace(/Ž/g, 'Z')
    .replace(/Đ/g, 'D')
    .replace(/\s+/g, ' ')
    .trim();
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

async function main(): Promise<void> {
  const danas = new Date().toISOString().slice(0, 10);
  const stari = (
    store as unknown as { listStaleProducts: (d: string) => Array<Record<string, unknown>> }
  ).listStaleProducts(danas);
  console.log(`zastarjelih artikala: ${stari.length} (fetched prije ${danas})`);
  if (stari.length === 0) return;

  let osvjezeno = 0;
  let index = 0;

  const radnik = async (): Promise<void> => {
    while (true) {
      const i = index++;
      if (i >= stari.length) return;
      const row = stari[i]!;
      const naslov = String(row.title ?? '');
      try {
        const res = await fetch(
          `${cfg.catalog.baseUrl}/search/suggest.json?q=${encodeURIComponent(naslov)}&resources%5Btype%5D=product&resources%5Blimit%5D=10`,
          { headers: UA, signal: AbortSignal.timeout(15000) },
        );
        if (res.ok) {
          const j = (await res.json()) as { resources?: { results?: { products?: SuggestProduct[] } } };
          const cilj = norm(naslov);
          const p = (j.resources?.results?.products ?? []).find(
            (x) => x.handle === row.handle || norm(String(x.title ?? '')) === cilj,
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
                description: ocisti(p.body) ?? (row.description as string | null) ?? null,
                price: Number.isFinite(cijena) ? cijena : (row.price as number | null),
                currency: Number.isFinite(cijena) ? 'BAM' : (row.currency as string | null),
                available: p.available ? 1 : 0,
                sku: (row.sku as string | null) ?? null,
                image_url:
                  typeof p.image === 'string'
                    ? p.image
                    : typeof p.featured_image === 'string'
                      ? p.featured_image
                      : ((row.image_url as string | null) ?? null),
                product_url: `${cfg.catalog.baseUrl}/products/${p.handle}`,
                source_url: `${cfg.catalog.baseUrl}/search/suggest.json`,
                source_updated_at: (row.source_updated_at as string | null) ?? null,
                fetched_at: new Date().toISOString(),
                variants: (row.variants as string | null) ?? null,
                dims: (row.dims as string | null) ?? null,
                option_names: (row.option_names as string | null) ?? null,
              },
            ]);
            osvjezeno++;
          }
        }
      } catch {
        /* preskoci */
      }
      await sleep(450);
      if (osvjezeno > 0 && osvjezeno % 100 === 0) console.log(`osvjezeno ${osvjezeno}/${stari.length}`);
    }
  };

  await Promise.all(Array.from({ length: 3 }, () => radnik()));
  console.log(`GOTOVO: osvjezeno ${osvjezeno} od ${stari.length}`);
}

void main();
