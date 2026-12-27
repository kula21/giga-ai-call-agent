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

async function sviHandleovi(): Promise<string[]> {
  const sve = new Set<string>();
  for (let i = 1; i <= 6; i++) {
    const url = `${cfg.catalog.baseUrl}/sitemap_products_${i}.xml?from=1&to=999999999999`;
    const res = await fetch(url, { headers: { 'User-Agent': UA['User-Agent'] }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) break;
    const xml = await res.text();
    const found = [...xml.matchAll(/\/products\/([a-z0-9-]+)/gi)].map((m) => m[1]!);
    if (found.length === 0) break;
    for (const h of found) sve.add(h);
    console.log(`sitemap ${i}: ${found.length} (ukupno ${sve.size})`);
    await sleep(400);
  }
  return [...sve];
}

async function dohvati(h: string): Promise<SuggestProduct | null> {
  const upit = h.replace(/-/g, ' ').split(' ').slice(0, 3).join(' ');
  const res = await fetch(
    `${cfg.catalog.baseUrl}/search/suggest.json?q=${encodeURIComponent(upit)}&resources%5Btype%5D=product&resources%5Blimit%5D=10`,
    { headers: UA, signal: AbortSignal.timeout(15000) },
  );
  if (!res.ok) return null;
  const j = (await res.json()) as { resources?: { results?: { products?: SuggestProduct[] } } };
  return (j.resources?.results?.products ?? []).find((x) => x.handle === h) ?? null;
}

async function main(): Promise<void> {
  const prije = store.catalogStats().products;
  console.log('proizvoda prije:', prije);

  const handleovi = await sviHandleovi();
  const imamo = store.productHandles();
  const fali = handleovi.filter((h) => !imamo.has(h));
  console.log(`sitemap: ${handleovi.length}, u bazi: ${imamo.size}, fali: ${fali.length}`);

  let dodano = 0;
  const RADNICI = 8;
  let index = 0;

  const radnik = async (): Promise<void> => {
    while (true) {
      const i = index++;
      if (i >= fali.length) return;
      const h = fali[i]!;
      try {
        const p = await dohvati(h);
        if (p) {
          const cijena = Number(p.price);
          store.upsertProducts([
            {
              external_id: String(p.id),
              handle: p.handle,
              title: String(p.title ?? '(bez naziva)'),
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
              source_url: `${cfg.catalog.baseUrl}/sitemap_products_1.xml`,
              source_updated_at: null,
              fetched_at: new Date().toISOString(),
              variants: null,
              dims: null,
              option_names: null,
            },
          ]);
          dodano++;
        }
      } catch {
        /* preskoci */
      }
      await sleep(180);
      if (dodano > 0 && dodano % 100 === 0) console.log(`dodano ${dodano} (${i}/${fali.length})`);
    }
  };

  await Promise.all(Array.from({ length: RADNICI }, () => radnik()));

  console.log(`GOTOVO: dodano ${dodano}, ukupno u bazi ${store.catalogStats().products}`);
}

void main();
