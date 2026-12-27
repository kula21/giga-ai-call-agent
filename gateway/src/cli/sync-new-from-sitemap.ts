import { loadConfig } from '../config/index.ts';
import { Store } from '../store/db.ts';

const cfg = loadConfig();
const store = new Store(process.env.DB_PATH ?? '');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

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

async function sviSaSajta(): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  for (let i = 1; i <= 6; i++) {
    const res = await fetch(
      `${cfg.catalog.baseUrl}/sitemap_products_${i}.xml?from=1&to=999999999999`,
      { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) },
    );
    if (!res.ok) break;
    const xml = await res.text();
    const blokovi = xml.split('<url>').slice(1);
    if (blokovi.length === 0) break;
    for (const b of blokovi) {
      const h = b.match(/\/products\/([a-z0-9-]+)/i)?.[1];
      const t = b.match(/<image:title>([^<]+)<\/image:title>/i)?.[1];
      if (h) mapa.set(h, (t ?? h.replace(/-/g, ' ')).replace(/&amp;/g, '&').trim());
    }
    await sleep(400);
  }
  return mapa;
}

async function main(): Promise<void> {
  const saSajta = await sviSaSajta();
  const imamo = store.productHandles();
  const novi = [...saSajta.entries()].filter(([h]) => !imamo.has(h));
  console.log(`sajt: ${saSajta.size} artikala, u bazi: ${imamo.size}, novih: ${novi.length}`);

  let dodano = 0;
  let index = 0;
  const ukupno = novi.length;

  const radnik = async (): Promise<void> => {
    while (true) {
      const i = index++;
      if (i >= ukupno) return;
      const [h, naslov] = novi[i]!;
      try {
        const res = await fetch(
          `${cfg.catalog.baseUrl}/search/suggest.json?q=${encodeURIComponent(naslov)}&resources%5Btype%5D=product&resources%5Blimit%5D=10`,
          { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) },
        );
        if (res.ok) {
          const j = (await res.json()) as { resources?: { results?: { products?: SuggestProduct[] } } };
          const cilj = norm(naslov);
          const p = (j.resources?.results?.products ?? []).find(
            (x) => x.handle === h || norm(String(x.title ?? '')) === cilj,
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
        }
      } catch {
        /* preskoci */
      }
      await sleep(500);
      if (dodano > 0 && dodano % 100 === 0) console.log(`dodano ${dodano} (${i}/${ukupno})`);
    }
  };

  await Promise.all(Array.from({ length: 3 }, () => radnik()));

  console.log(`GOTOVO: novih dodano ${dodano}, ukupno u bazi ${store.catalogStats().products}`);
}

void main();
