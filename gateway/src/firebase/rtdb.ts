/**
 * Firebase Realtime Database (RTDB) — slanje podataka preko REST API-ja.
 *
 * Zašto REST, a ne Admin SDK: gateway radi lokalno i ne treba mu ceo Firebase SDK.
 * RTDB REST je isti format i radi sa istim URL-om iz web konfiguracije.
 *
 * Sigurnost: piše se na URL iz .env (FIREBASE_DATABASE_URL). Ako su pravila
 * baze zatvorena za pisanje, postavi FIREBASE_DB_SECRET ili koristi Admin SDK.
 *
 * VAŽNO: ovdje se šalje SAMO namještaj i kućne potrepštine (vidi catalogFilter.ts).
 * Tehnika, auto dijelovi, kablovi i hard diskovi se nikada ne šalju.
 */

export interface RtdbProduct {
  naziv: string;
  cijena: number | null;
  kategorija: string;
  brend: string;
  dostupno: boolean;
  link: string;
  slika: string;
  opis: string;
  izvor: string;
  azurirano: string;
}

export interface RtdbConfig {
  databaseUrl: string;
  secret?: string;
  timeoutMs?: number;
}

function cleanBase(url: string): string {
  return url.replace(/\/+$/, '');
}

function authQs(cfg: RtdbConfig): string {
  return cfg.secret ? `?auth=${encodeURIComponent(cfg.secret)}` : '';
}

async function request(
  cfg: RtdbConfig,
  method: 'PUT' | 'PATCH' | 'GET' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<unknown> {
  const url = `${cleanBase(cfg.databaseUrl)}/${path}.json${authQs(cfg)}`;
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(cfg.timeoutMs ?? 30_000),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`RTDB ${method} /${path} -> HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function rtdbGet(cfg: RtdbConfig, path: string): Promise<unknown> {
  return request(cfg, 'GET', path);
}

export async function rtdbPut(cfg: RtdbConfig, path: string, value: unknown): Promise<void> {
  await request(cfg, 'PUT', path, value);
}

export async function rtdbPatch(cfg: RtdbConfig, path: string, value: Record<string, unknown>): Promise<void> {
  await request(cfg, 'PATCH', path, value);
}

/** Kljuc za RTDB: mala slova, bez dijakritike, bez nedozvoljenih znakova. */
export function firebaseKey(input: string, fallback = 'proizvod'): string {
  const k = input
    .toLowerCase()
    .replace(/[čć]/g, 'c')
    .replace(/š/g, 's')
    .replace(/ž/g, 'z')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return k || fallback;
}

/**
 * Upisuje proizvode u /products u batch-evima.
 * Vraća broj poslanih zapisa.
 */
export async function pushProducts(
  cfg: RtdbConfig,
  products: Record<string, RtdbProduct>,
  batchSize = 150,
  onProgress?: (sent: number, total: number) => void,
): Promise<number> {
  const entries = Object.entries(products);
  let sent = 0;
  for (let i = 0; i < entries.length; i += batchSize) {
    const slice = entries.slice(i, i + batchSize);
    const chunk: Record<string, RtdbProduct> = {};
    for (const [k, v] of slice) chunk[k] = v;
    await rtdbPatch(cfg, 'products', chunk);
    sent += slice.length;
    onProgress?.(sent, entries.length);
  }
  return sent;
}

/** Meta podaci — da panel zna odakle je katalog i kada je osvježen. */
export interface CatalogMeta {
  count: number;
  source: string;
  syncedAt: string;
  filter: string;
  excluded: number;
}

export async function pushCatalogMeta(cfg: RtdbConfig, meta: CatalogMeta): Promise<void> {
  await rtdbPut(cfg, 'meta/catalog', meta);
}

/** Javne postavke asistentice (bez ikakvih tajni). */
export interface PublicSettings {
  name: string;
  companyName: string;
  openingMessage: string;
  voice: string;
  model: string;
  language: string;
}

export async function pushSettings(cfg: RtdbConfig, settings: PublicSettings): Promise<void> {
  await rtdbPut(cfg, 'settings', {
    ...settings,
    azurirano: new Date().toISOString(),
  });
}

/** Živo stanje poziva (Faza 2: praćenje sa telefona). */
export async function pushCallState(
  cfg: RtdbConfig,
  callId: string,
  state: Record<string, unknown>,
): Promise<void> {
  await rtdbPatch(cfg, `live/${firebaseKey(callId)}`, {
    ...state,
    updatedAt: Date.now(),
  });
}

/** Kratki test da baza prima upis (i da pravila nisu zaključana). */
export async function pingRtdb(cfg: RtdbConfig): Promise<{ ok: boolean; detail: string }> {
  try {
    await request(cfg, 'PUT', 'health/gateway', {
      ok: true,
      ts: new Date().toISOString(),
      app: 'Giga AI Voice',
    });
    return { ok: true, detail: 'upis radi' };
  } catch (e) {
    return { ok: false, detail: (e as Error).message };
  }
}
