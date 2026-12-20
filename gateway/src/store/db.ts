/**
 * Lokalna baza (SQLite preko ugrađenog node:sqlite — bez native modula).
 *
 * Zašto SQLite, a ne Firebase u Fazi 1:
 *  - sve je lokalno, nema kredencijala ni mreže, ne dira Giga sisteme
 *  - potreban nam je perzistentan zapis poziva, transkripata, kataloga i postavki
 * Prelazak na Firebase/Firestore kasnije = samo zamjena ovog modula
 * (svi pozivaoci koriste repozitorij API ispod).
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { logger } from '../util/logger.ts';
import { porodica } from '../products/relevance.ts';

const log = logger('db');

export interface OrderItem {
  naziv: string;
  kolicina: number;
  cijena?: number | null;
  link?: string;
}

export interface OrderRow {
  id: number;
  call_id: string | null;
  ime: string;
  prezime: string;
  telefon: string;
  adresa: string | null;
  postanski_broj: string | null;
  grad: string | null;
  proizvodi: string;
  napomena: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface OrderInput {
  callId?: string | null;
  ime: string;
  prezime: string;
  adresa?: string | null;
  postanskiBroj?: string | null;
  grad?: string | null;
  telefon: string;
  proizvodi: OrderItem[];
  napomena?: string | null;
}

export interface AiRuleRow {
  id: number;
  title: string;
  triggers: string;
  answer: string;
  priority: number;
  enabled: number;
  created_at: string;
  updated_at: string;
}

export interface AiRuleInput {
  title: string;
  triggers: string;
  answer: string;
  priority?: number;
  enabled?: boolean;
}

export interface ProductRow {
  id?: number;
  external_id: string;
  handle: string;
  title: string;
  vendor: string | null;
  product_type: string | null;
  tags: string | null;
  description: string | null;
  price: number | null;
  currency: string | null;
  available: number;
  sku: string | null;
  image_url: string | null;
  product_url: string;
  source_url: string;
  source_updated_at: string | null;
  fetched_at: string;
  /** JSON: [{ naziv, sku, cijena, dostupno, dimenzija, boja, ostalo }] */
  variants?: string | null;
  /** Dimenzije iz naziva/varijanti, npr. "153x40". */
  dims?: string | null;
  /** JSON: nazivi opcija, npr. ["Dimenzija","Boja"]. */
  option_names?: string | null;
}

export interface ProductSearchParams {
  query?: string;
  category?: string;
  maxPrice?: number;
  minPrice?: number;
  availableOnly?: boolean;
  limit?: number;
}

export interface CallRecord {
  id: string;
  started_at: string;
  ended_at: string | null;
  duration_ms: number | null;
  caller_number: string | null;
  caller_name: string | null;
  status: string;
  mode: string;
  channel_id: string | null;
  bridge_id: string | null;
  tool_calls: number;
  error: string | null;
}

export interface MessageRecord {
  id: number;
  call_id: string;
  ts: string;
  role: string;
  text: string | null;
  tool_name: string | null;
}

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Pravila koja administrator piše, a AI ih se mora držati u razgovoru.
CREATE TABLE IF NOT EXISTS ai_rules (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  title      TEXT NOT NULL,
  triggers   TEXT NOT NULL DEFAULT '',
  answer     TEXT NOT NULL,
  priority   INTEGER NOT NULL DEFAULT 0,
  enabled    INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_rules_enabled ON ai_rules(enabled);

CREATE TABLE IF NOT EXISTS products (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  external_id       TEXT NOT NULL UNIQUE,
  handle            TEXT NOT NULL,
  title             TEXT NOT NULL,
  vendor            TEXT,
  product_type      TEXT,
  tags              TEXT,
  description       TEXT,
  price             REAL,
  currency          TEXT,
  available         INTEGER NOT NULL DEFAULT 0,
  sku               TEXT,
  image_url         TEXT,
  product_url       TEXT NOT NULL,
  source_url        TEXT NOT NULL,
  source_updated_at TEXT,
  fetched_at        TEXT NOT NULL,
  variants          TEXT,
  dims              TEXT,
  option_names      TEXT
);
CREATE INDEX IF NOT EXISTS idx_products_handle ON products(handle);
CREATE INDEX IF NOT EXISTS idx_products_type ON products(product_type);
CREATE INDEX IF NOT EXISTS idx_products_price ON products(price);

CREATE VIRTUAL TABLE IF NOT EXISTS products_fts USING fts5(
  title, description, vendor, product_type, tags,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS catalog_sync (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at     TEXT NOT NULL,
  finished_at    TEXT,
  status         TEXT NOT NULL,
  products_count INTEGER DEFAULT 0,
  error          TEXT
);

CREATE TABLE IF NOT EXISTS calls (
  id             TEXT PRIMARY KEY,
  started_at     TEXT NOT NULL,
  ended_at       TEXT,
  duration_ms    INTEGER,
  caller_number  TEXT,
  caller_name    TEXT,
  status         TEXT NOT NULL,
  mode           TEXT NOT NULL,
  channel_id     TEXT,
  bridge_id      TEXT,
  tool_calls     INTEGER NOT NULL DEFAULT 0,
  error          TEXT
);
CREATE INDEX IF NOT EXISTS idx_calls_started ON calls(started_at DESC);

-- Telefonske narudžbe (kupac naruči preko poziva).
CREATE TABLE IF NOT EXISTS orders (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  call_id     TEXT,
  ime         TEXT NOT NULL,
  prezime     TEXT NOT NULL,
  telefon     TEXT NOT NULL,
  proizvodi   TEXT NOT NULL DEFAULT '[]',
  adresa      TEXT,
  postanski_broj TEXT,
  grad        TEXT,
  napomena    TEXT,
  status      TEXT NOT NULL DEFAULT 'novo',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at DESC);

-- RADNA VERZIJA NARUDŽBE po pozivu.
-- Zašto: model u svakom koraku pošalje samo novi podatak i izgubi prethodne
-- („zaboravio je da nastavi sa uzimanjem podataka"). Zato podatke spajamo na
-- serveru: svaki poziv alata dopunjuje radnu verziju, a ne počinje ispočetka.
CREATE TABLE IF NOT EXISTS order_drafts (
  call_id    TEXT PRIMARY KEY,
  data       TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS call_messages (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  call_id   TEXT NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
  ts        TEXT NOT NULL,
  role      TEXT NOT NULL,
  text      TEXT,
  tool_name TEXT
);
CREATE INDEX IF NOT EXISTS idx_messages_call ON call_messages(call_id, id);
`;

export class Store {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    mkdirSync(dirname(dbPath), { recursive: true });
    // Zaštita: WSL putanja („/home/...") na Windowsu ne postoji — SQLite bi tiho
    // napravio PRAZNU bazu i sve bi izgledalo kao da katalog ne postoji.
    if (process.platform === 'win32' && /^\/(home|var|tmp|opt|srv)\b/.test(dbPath)) {
      throw new Error(
        `DB_PATH=${dbPath} je Linux putanja, a program radi na Windowsu. ` +
          'Pokreni unutar WSL-a ili postavi Windows putanju (npr. C:/giga-ai-voice/data/giga-voice.db).',
      );
    }
    this.db = new DatabaseSync(dbPath);
    // Zaštita od paralelnog pristupa: alat i gateway znaju raditi u isto vrijeme
    // (testovi), a SQLite tada znajaviti „database disk image is malformed".
    // Sa busy_timeout čeka umjesto da pukne.
    try {
      this.db.exec('PRAGMA busy_timeout = 5000');
      this.db.exec('PRAGMA synchronous = NORMAL');
    } catch {
      /* pragme nisu kritične */
    }
    this.db.exec(SCHEMA);
    this.migrate();
    log.info(`Baza spremna: ${dbPath}`);
  }

  /**
   * Dodaje nove kolone u postojeću bazu (SQLite ne mijenja CREATE TABLE retroaktivno).
   * Sigurno za pokretanje više puta.
   */
  private migrate(): void {
    const cols = this.db.prepare('PRAGMA table_info(products)').all() as { name: string }[];
    const have = new Set(cols.map((c) => c.name));
    for (const col of ['variants', 'dims', 'option_names']) {
      if (!have.has(col)) {
        this.db.exec(`ALTER TABLE products ADD COLUMN ${col} TEXT`);
        log.info(`Migracija: dodana kolona products.${col}`);
      }
    }

    const ocols = this.db.prepare('PRAGMA table_info(orders)').all() as { name: string }[];
    const ohave = new Set(ocols.map((c) => c.name));
    for (const col of ['adresa', 'postanski_broj', 'grad']) {
      if (!ohave.has(col)) {
        this.db.exec(`ALTER TABLE orders ADD COLUMN ${col} TEXT`);
        log.info(`Migracija: dodana kolona orders.${col}`);
      }
    }
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      /* ignore */
    }
  }

  // --------------------------------------------------------- settings ------
  getSettings(): Record<string, string> {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
    const out: Record<string, string> = {};
    for (const r of rows) out[r.key] = r.value;
    return out;
  }

  setSettings(patch: Record<string, string>): void {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      'INSERT INTO settings(key, value, updated_at) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    );
    for (const [k, v] of Object.entries(patch)) stmt.run(k, String(v), now);
  }

  // --------------------------------------------------------- orders -------

  listOrders(limit = 200, status?: string): OrderRow[] {
    const sql = status
      ? 'SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC LIMIT ?'
      : 'SELECT * FROM orders ORDER BY created_at DESC LIMIT ?';
    const stmt = this.db.prepare(sql);
    return (status ? stmt.all(status, limit) : stmt.all(limit)) as unknown as OrderRow[];
  }

  getOrder(id: number): OrderRow | null {
    return (this.db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as unknown as OrderRow) ?? null;
  }

  createOrder(input: OrderInput): OrderRow {
    const now = new Date().toISOString();
    const info = this.db
      .prepare(
        'INSERT INTO orders(call_id, ime, prezime, telefon, proizvodi, adresa, postanski_broj, grad, ' +
          'napomena, status, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        input.callId ?? null,
        input.ime.trim(),
        input.prezime.trim(),
        input.telefon.trim(),
        JSON.stringify(input.proizvodi ?? []),
        input.adresa?.trim() || null,
        input.postanskiBroj?.trim() || null,
        input.grad?.trim() || null,
        input.napomena?.trim() || null,
        'novo',
        now,
        now,
      );
    return this.getOrder(Number(info.lastInsertRowid)) as OrderRow;
  }

  /** Briše test-narudžbe (ime i prezime) — koristi se samo u testovima. */
  deleteTestOrders(punoIme: string): number {
    try {
      const info = this.db.prepare("DELETE FROM orders WHERE (ime || ' ' || prezime) = ?").run(punoIme);
      return Number(info.changes ?? 0);
    } catch {
      return 0;
    }
  }

  updateOrderStatus(id: number, status: string): OrderRow | null {
    this.db
      .prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, new Date().toISOString(), id);
    return this.getOrder(id);
  }

  deleteOrder(id: number): boolean {
    return this.db.prepare('DELETE FROM orders WHERE id = ?').run(id).changes > 0;
  }

  orderStats(): { total: number; novo: number; obradeno: number } {
    const rows = this.db.prepare('SELECT status, COUNT(*) AS c FROM orders GROUP BY status').all() as Array<{
      status: string;
      c: number;
    }>;
    const total = rows.reduce((a, r) => a + r.c, 0);
    return {
      total,
      novo: rows.find((r) => r.status === 'novo')?.c ?? 0,
      obradeno: rows.find((r) => r.status === 'obradeno')?.c ?? 0,
    };
  }

  // ----------------------------------------------------- ai rules --------

  listRules(onlyEnabled = false): AiRuleRow[] {
    const sql = onlyEnabled
      ? 'SELECT * FROM ai_rules WHERE enabled = 1 ORDER BY priority DESC, id ASC'
      : 'SELECT * FROM ai_rules ORDER BY priority DESC, id ASC';
    return this.db.prepare(sql).all() as unknown as AiRuleRow[];
  }

  getRule(id: number): AiRuleRow | null {
    const row = this.db.prepare('SELECT * FROM ai_rules WHERE id = ?').get(id) as unknown as AiRuleRow | undefined;
    return row ?? null;
  }

  createRule(input: AiRuleInput): AiRuleRow {
    const now = new Date().toISOString();
    const info = this.db
      .prepare(
        'INSERT INTO ai_rules(title, triggers, answer, priority, enabled, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        input.title.trim(),
        (input.triggers ?? '').trim(),
        input.answer.trim(),
        input.priority ?? 0,
        input.enabled === false ? 0 : 1,
        now,
        now,
      );
    return this.getRule(Number(info.lastInsertRowid)) as AiRuleRow;
  }

  updateRule(id: number, input: Partial<AiRuleInput>): AiRuleRow | null {
    const existing = this.getRule(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(
        'UPDATE ai_rules SET title = ?, triggers = ?, answer = ?, priority = ?, enabled = ?, updated_at = ? WHERE id = ?',
      )
      .run(
        input.title !== undefined ? input.title.trim() : existing.title,
        input.triggers !== undefined ? input.triggers.trim() : existing.triggers,
        input.answer !== undefined ? input.answer.trim() : existing.answer,
        input.priority !== undefined ? input.priority : existing.priority,
        input.enabled !== undefined ? (input.enabled ? 1 : 0) : existing.enabled,
        now,
        id,
      );
    return this.getRule(id);
  }

  deleteRule(id: number): boolean {
    return this.db.prepare('DELETE FROM ai_rules WHERE id = ?').run(id).changes > 0;
  }

  /**
   * Nađi pravila čiji se okidač pominje u tekstu kupca.
   * Poređenje je bez dijakritike i bez obzira na velika/mala slova.
   * Pravilo sa praznim okidačem važi uvijek.
   */
  matchRules(text: string): AiRuleRow[] {
    const rules = this.listRules(true);
    const hay = ` ${stripDiacritics(text.toLowerCase()).replace(/[^a-z0-9]+/g, ' ').trim()} `;
    const hits: AiRuleRow[] = [];
    for (const rule of rules) {
      const triggers = rule.triggers
        .split(/[,;\n]/)
        .map((t) => stripDiacritics(t.toLowerCase()).replace(/[^a-z0-9]+/g, ' ').trim())
        .filter(Boolean);
      if (triggers.length === 0) continue; // prazna okidača = pravilo ide samo u prompt
      if (triggers.some((t) => hay.includes(` ${t} `) || hay.includes(t))) hits.push(rule);
    }
    return hits;
  }

  // --------------------------------------------------------- catalog ------
  clearProducts(): void {
    this.db.exec('DELETE FROM products_fts');
    this.db.exec('DELETE FROM products');
  }

  upsertProducts(rows: ProductRow[]): number {
    const now = new Date().toISOString();
    const upsert = this.db.prepare(`
      INSERT INTO products (external_id, handle, title, vendor, product_type, tags, description,
                            price, currency, available, sku, image_url, product_url, source_url,
                            source_updated_at, fetched_at, variants, dims, option_names)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(external_id) DO UPDATE SET
        handle = excluded.handle, title = excluded.title, vendor = excluded.vendor,
        product_type = excluded.product_type, tags = excluded.tags, description = excluded.description,
        price = excluded.price, currency = excluded.currency, available = excluded.available,
        sku = excluded.sku, image_url = excluded.image_url, product_url = excluded.product_url,
        source_url = excluded.source_url, source_updated_at = excluded.source_updated_at,
        fetched_at = excluded.fetched_at, variants = excluded.variants, dims = excluded.dims,
        option_names = excluded.option_names
    `);
    const getId = this.db.prepare('SELECT id FROM products WHERE external_id = ?');
    const ftsDelete = this.db.prepare('DELETE FROM products_fts WHERE rowid = ?');
    const ftsInsert = this.db.prepare(
      'INSERT INTO products_fts(rowid, title, description, vendor, product_type, tags) VALUES (?, ?, ?, ?, ?, ?)',
    );

    let count = 0;
    this.db.exec('BEGIN');
    try {
      for (const r of rows) {
        upsert.run(
          r.external_id,
          r.handle,
          r.title,
          r.vendor,
          r.product_type,
          r.tags,
          r.description,
          r.price,
          r.currency,
          r.available ? 1 : 0,
          r.sku,
          r.image_url,
          r.product_url,
          r.source_url,
          r.source_updated_at,
          r.fetched_at || now,
          r.variants ?? null,
          r.dims ?? null,
          r.option_names ?? null,
        );
        const row = getId.get(r.external_id) as { id: number } | undefined;
        if (row) {
          ftsDelete.run(row.id);
          ftsInsert.run(row.id, r.title, r.description ?? '', r.vendor ?? '', r.product_type ?? '', r.tags ?? '');
        }
        count++;
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return count;
  }

  recordSync(status: string, productsCount: number, error?: string | null): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO catalog_sync(started_at, finished_at, status, products_count, error) VALUES(?, ?, ?, ?, ?)',
      )
      .run(now, now, status, productsCount, error ?? null);
  }

  catalogStats(): { products: number; lastSync: Record<string, unknown> | null; categories: number } {
    const total = this.db.prepare('SELECT COUNT(*) AS c FROM products').get() as { c: number };
    const cats = this.db.prepare('SELECT COUNT(DISTINCT product_type) AS c FROM products').get() as { c: number };
    const last = this.db.prepare('SELECT * FROM catalog_sync ORDER BY id DESC LIMIT 1').get() as
      | Record<string, unknown>
      | undefined;
    return { products: total?.c ?? 0, categories: cats?.c ?? 0, lastSync: last ?? null };
  }

  /**
   * Pretraga kataloga.
   * Primarno FTS5 (diakritika neutralizovana: č/ć/š/ž/đ), sa LIKE fallback-om
   * za slučajeve kad korisnik traži npr. "55 inca" ili dio riječi.
   */
  searchProducts(params: ProductSearchParams): ProductRow[] {
    const limit = Math.min(Math.max(params.limit ?? 8, 1), 40);
    const where: string[] = [];
    const args: Array<string | number> = [];

    if (params.minPrice !== undefined && Number.isFinite(params.minPrice)) {
      where.push('p.price >= ?');
      args.push(params.minPrice);
    }
    if (params.maxPrice !== undefined && Number.isFinite(params.maxPrice)) {
      where.push('p.price <= ?');
      args.push(params.maxPrice);
    }
    if (params.availableOnly) where.push('p.available = 1');
    if (params.category) {
      where.push('(lower(p.product_type) LIKE ? OR lower(p.tags) LIKE ?)');
      const c = `%${stripDiacritics(params.category.toLowerCase())}%`;
      args.push(c, c);
    }

    const query = (params.query ?? '').trim();
    if (query) {
      const ftsQuery = buildFtsQuery(query);
      if (ftsQuery) {
        try {
          const sql = `
            SELECT p.* FROM products_fts f
            JOIN products p ON p.id = f.rowid
            WHERE products_fts MATCH ? ${where.length ? 'AND ' + where.join(' AND ') : ''}
            ORDER BY bm25(products_fts) ASC
            LIMIT ?
          `;
          return this.db.prepare(sql).all(ftsQuery, ...args, limit) as unknown as ProductRow[];
        } catch (err) {
          log.warn(`FTS pretraga nije uspjela (${(err as Error).message}); koristim LIKE.`);
        }
      }
      // LIKE fallback — bez diakritike, po svim bitnim poljima
      const tokens = tokenize(query);
      // Ako upit nema nijednu upotrebljivu riječ, ne sastavljaj SQL sa praznim
      // uslovom (to je rušilo pretragu: „near ORDER: syntax error").
      if (tokens.length === 0) {
        // Nema riječi za pretragu — koristi samo filtere (cijena, dostupno, kategorija).
        if (where.length === 0) return [];
        const sqlBezRijeci = `
          SELECT p.* FROM products p
          WHERE ${where.join(' AND ')}
          ORDER BY p.available DESC, p.price ASC
          LIMIT ?`;
        return this.db.prepare(sqlBezRijeci).all(...args, limit) as unknown as ProductRow[];
      }
      const likes: string[] = [];
      for (const t of tokens) {
        likes.push('(lower(p.title) LIKE ? OR lower(p.description) LIKE ? OR lower(p.product_type) LIKE ? OR lower(p.tags) LIKE ? OR lower(p.vendor) LIKE ?)');
        const l = `%${stripDiacritics(t)}%`;
        args.push(l, l, l, l, l);
      }
      const sql = `
        SELECT p.* FROM products p
        WHERE ${likes.join(' AND ')} ${where.length ? 'AND ' + where.join(' AND ') : ''}
        ORDER BY p.available DESC, p.price ASC
        LIMIT ?
      `;
      return this.db.prepare(sql).all(...args, limit) as unknown as ProductRow[];
    }

    const sql = `SELECT p.* FROM products p
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY p.available DESC, p.price ASC LIMIT ?`;
    return this.db.prepare(sql).all(...args, limit) as unknown as ProductRow[];
  }

  getProduct(opts: { handle?: string; sku?: string; id?: number; title?: string }): ProductRow | null {
    if (opts.id !== undefined) {
      return (this.db.prepare('SELECT * FROM products WHERE id = ?').get(opts.id) as ProductRow) ?? null;
    }
    if (opts.handle) {
      const row = this.db
        .prepare('SELECT * FROM products WHERE handle = ? OR external_id = ?')
        .get(opts.handle, opts.handle) as ProductRow | undefined;
      if (row) return row;
    }
    if (opts.sku) {
      const row = this.db.prepare('SELECT * FROM products WHERE sku = ?').get(opts.sku) as ProductRow | undefined;
      if (row) return row;
    }
    if (opts.title) {
      const found = this.searchProducts({ query: opts.title, limit: 1 });
      return found[0] ?? null;
    }
    return null;
  }

  // ------------------------------------------------------- radna narudžba ---
  getOrderDraft(callId: string): Record<string, unknown> {
    if (!callId) return {};
    const row = this.db.prepare('SELECT data FROM order_drafts WHERE call_id = ?').get(callId) as
      | { data: string }
      | undefined;
    if (!row) return {};
    try {
      return JSON.parse(row.data) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  saveOrderDraft(callId: string, data: Record<string, unknown>): void {
    if (!callId) return;
    this.db
      .prepare(
        `INSERT INTO order_drafts (call_id, data, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(call_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
      )
      .run(callId, JSON.stringify(data), new Date().toISOString());
  }

  clearOrderDraft(callId: string): void {
    if (!callId) return;
    this.db.prepare('DELETE FROM order_drafts WHERE call_id = ?').run(callId);
  }

  /**
   * PREGLED PONUDE — šta uopšte imamo, po vrstama proizvoda.
   *
   * Zašto: kad kupac kaže nešto što ne umijemo da prepoznamo, agent mora
   * ostati prodavac — reći šta ima u toj oblasti i pitati šta ga zanima,
   * umjesto „ne razumijem" (20.12.2026).
   */
  kategorije(limit = 12): Array<{ vrsta: string; ukupno: number; dostupno: number; primjer: string }> {
    // Katalog nije samo namještaj — u njemu su i auto-dijelovi, pa se vraćaju
    // bezvrijedne vrste poput „ne koristimo /Blenda". Zato se ovdje broji po
    // LJUDSKIM kategorijama (stolica, sto, ormar, krevet...) iz naziva proizvoda.
    const nazivi = this.db
      .prepare("SELECT title, available FROM products WHERE available = 1")
      .all() as Array<{ title: string; available: number }>;
    const brojac = new Map<string, { ukupno: number; dostupno: number; primjer: string }>();
    for (const r of nazivi) {
      const p = porodica(r.title);
      const vrsta = p ? p.naziv : 'ostalo';
      const stavka = brojac.get(vrsta) ?? { ukupno: 0, dostupno: 0, primjer: r.title };
      stavka.ukupno++;
      stavka.dostupno += r.available === 1 ? 1 : 0;
      brojac.set(vrsta, stavka);
    }
    // Ljudski nazivi vrsta (kako kupac govori), bez beskorisnog „ostalo".
    const NAZIVI: Record<string, string> = {
      sto: 'stolovi',
      ormar: 'ormari i komode',
      sjediste: 'stolice i fotelje',
      rasvjeta: 'rasvjeta',
      spavanje: 'kreveti',
      kupatilo: 'kupatilo',
      vanjsko: 'bašta i terasa',
      traka: 'trake za trčanje',
      tehnika: 'tehnika',
      ogledalo: 'ogledala',
      tepih: 'tepisi',
      spavanje: 'kreveti',
    };
    return [...brojac.entries()]
      .map(([vrsta, s]) => ({ vrsta: NAZIVI[vrsta] ?? vrsta, ...s }))
      .filter((k) => k.dostupno > 0 && k.vrsta !== 'ostalo')
      .sort((a, b) => b.dostupno - a.dostupno)
      .slice(0, limit);
  }

  /**
   * Najbliži nazivi iz CIJELOG kataloga (kad ništa drugo ne pomogne).
   * Vraća dostupne proizvode čiji naziv sadrži bar jednu dužu riječ iz upita.
   */
  /**
   * PRETRAGA CIJELOG KATALOGA po korijenima riječi (LIKE), bez FTS rangiranja.
   *
   * Zašto: FTS traži SVE riječi i ne pravi razliku jednina/množina, pa se tačan
   * artikal lako izgubi („omniquad ogledalo" nije našao OMNIQUAD SET).
   */
  katalogPretraga(rijeci: string[], limit = 60): ProductRow[] {
    const korijeni = [...new Set(rijeci.map((r) => r.toLowerCase().slice(0, 5)).filter((r) => r.length >= 3))];
    if (korijeni.length === 0) return [];
    const uslovi = korijeni.map(() => 'lower(p.title) LIKE ?');
    const args: Array<string | number> = korijeni.map((k) => `%${k}%`);
    args.push(limit);
    return this.db
      .prepare(
        `SELECT p.* FROM products p WHERE ${uslovi.join(' OR ')} ORDER BY p.available DESC, p.price ASC LIMIT ?`,
      )
      .all(...args) as unknown as ProductRow[];
  }

  /**
   * Proizvodi TAČNO u rasponu cijene, uz riječi iz upita (korijen riječi).
   *
   * Zašto: FTS rangiranje zakopa tačan model (KODU 40X60, 75 KM) iza 40 drugih
   * rezultata, pa pretraga „ormarići od 75" nije našla KODU (20.12.2026).
   */
  byPriceRange(min: number, max: number, rijeci: string[], limit = 40): ProductRow[] {
    const korijeni = rijeci
      .map((r) => r.toLowerCase().slice(0, 5))
      .filter((r) => r.length >= 3);
    const uslovi = korijeni.map(() => 'lower(p.title) LIKE ?');
    const args: Array<string | number> = [min, max];
    for (const k of korijeni) args.push(`%${k}%`);
    const sql =
      'SELECT p.* FROM products p WHERE p.price BETWEEN ? AND ?' +
      (uslovi.length ? ` AND (${uslovi.join(' OR ')})` : '') +
      ' ORDER BY p.available DESC, p.price ASC LIMIT ?';
    args.push(limit);
    return this.db.prepare(sql).all(...args) as unknown as ProductRow[];
  }

  najblizi(rijeci: string[], limit = 6): ProductRow[] {
    const izbor = rijeci.filter((r) => r.length >= 4).slice(0, 4);
    if (izbor.length === 0) return [];
    const out = new Map<string, ProductRow>();
    for (const r of izbor) {
      for (const row of this.searchProducts({ query: r, limit })) {
        if (!out.has(row.handle)) out.set(row.handle, row);
      }
    }
    return [...out.values()].sort((a, b) => (b.available ?? 0) - (a.available ?? 0)).slice(0, limit);
  }

  /**
   * Koliko proizvoda datog brenda odgovara i nekoj od ostalih riječi upita.
   *
   * Zašto: „furi stolica" je jednako blizu brendovima FURY (stolice) i SURI
   * (ogledala). Bez ovoga se bira prvi i kupac dobije ogledalo.
   */
  brandMatches(brand: string, drugi: string[]): number {
    if (!brand) return 0;
    const b = brand.toUpperCase();
    const rijeci = drugi.map((r) => r.toLowerCase()).filter((r) => r.length >= 3);
    const rows = this.db
      .prepare('SELECT title FROM products WHERE upper(title) LIKE ?')
      .all(`%${b}%`) as { title: string }[];
    let n = 0;
    for (const r of rows) {
      const naslov = r.title.toLowerCase();
      if (rijeci.length === 0 || rijeci.some((w) => naslov.includes(w))) n++;
    }
    return n;
  }

  /** Spisak brendova (prva riječ naziva) — za ispravljanje pogrešno prepoznatih imena. */
  brands(): string[] {
    const rows = this.db.prepare('SELECT title FROM products').all() as { title: string }[];
    const set = new Set<string>();
    for (const r of rows) {
      const prva = (r.title ?? '').trim().split(/\s+/)[0] ?? '';
      if (prva.length >= 3 && /^[A-Za-zČĆŽŠĐčćžšđ0-9]+$/.test(prva)) set.add(prva.toUpperCase());
    }
    return [...set];
  }

  /**
   * Traži proizvode po MJERAMA (npr. 140x220) — u naslovu i u koloni dims.
   *
   * Zašto: kupac dimenzije kaže riječima („sto četrdeset puta dvjesto dvadeset"),
   * a FTS ne vidi brojeve unutar „140X220CM". Bez ovoga alat odgovori da tog
   * ormara nema, iako je u ponudi.
   */
  searchByDimensions(nums: number[], prefer: string[] = [], limit = 12): ProductRow[] {
    if (nums.length === 0) return [];
    const uslovi: string[] = [];
    const args: Array<string | number> = [];
    for (const n of nums.slice(0, 4)) {
      uslovi.push("(lower(p.title) LIKE ? OR lower(COALESCE(p.dims,'')) LIKE ?)");
      args.push(`%${n}%`, `%${n}%`);
    }
    // Artikli čiji naziv sadrži traženu vrstu („ormar") idu prvi.
    let redoslijed = 'p.available DESC, p.price ASC';
    const prefArgs: string[] = [];
    if (prefer.length > 0) {
      const dijelovi = prefer
        .slice(0, 4)
        .map((w) => {
          prefArgs.push(`%${w.toLowerCase()}%`);
          return 'lower(p.title) LIKE ?';
        })
        .join(' OR ');
      redoslijed = `CASE WHEN (${dijelovi}) THEN 0 ELSE 1 END, p.available DESC, p.price ASC`;
    }
    const sql = `
      SELECT p.* FROM products p
      WHERE ${uslovi.join(' AND ')}
      ORDER BY ${redoslijed}
      LIMIT ?`;
    return this.db.prepare(sql).all(...args, ...prefArgs, limit) as unknown as ProductRow[];
  }

  listProducts(limit = 50, offset = 0): ProductRow[] {
    return this.db
      .prepare('SELECT * FROM products ORDER BY fetched_at DESC, title ASC LIMIT ? OFFSET ?')
      .all(limit, offset) as unknown as ProductRow[];
  }

  /**
   * Fuzzy pretraga — za slučajeve kada govor bude pogrešno prepoznat
   * (npr. kupac kaže "pulsar", ASR čuje "pull star").
   *
   * Radi na trigram-sličnosti riječi: "pulstar"/"pulsar" → visoka sličnost.
   * Poziva se SAMO kad tačna pretraga vrati 0, pa ne usporava normalan rad.
   */
  fuzzySearch(query: string, limit = 5): ProductRow[] {
    const words = tokenize(query).filter((w) => w.length >= 3);
    if (words.length === 0) return [];
    // ASR često razdvoji jednu riječ na dvije ("pulsar" -> "pull star"),
    // pa pored pojedinih riječi poredimo i spojeni upit.
    const probes = words.length > 1 ? [...words, words.join('')] : words;

    const rows = this.db
      .prepare('SELECT * FROM products WHERE title IS NOT NULL LIMIT 5000')
      .all() as unknown as ProductRow[];

    const scored: Array<{ row: ProductRow; score: number }> = [];
    for (const row of rows) {
      const title = stripDiacritics(row.title.toLowerCase());
      const type = stripDiacritics((row.product_type ?? '').toLowerCase());
      let hits = 0;
      let best = 0;
      let joinedBonus = 0;
      const tokens = title.split(/[^a-z0-9]+/);
      for (let pi = 0; pi < probes.length; pi++) {
        const w = probes[pi];
        const isJoined = probes.length > words.length && pi === probes.length - 1;
        let wordBest = 0;
        for (const t of tokens) {
          if (t.length < 3) continue;
          const s = Math.max(trigramSimilarity(w, t), levenshteinSimilarity(w, t));
          if (s > wordBest) wordBest = s;
          if (wordBest >= 0.99) break;
        }
        if (wordBest >= 0.55) hits++;
        // spojeni upit je najjači signal ("pull star" -> "pulsar"): nosi veću težinu
        if (isJoined && wordBest >= 0.65) joinedBonus = Math.max(joinedBonus, wordBest * 3);
        best += wordBest;
      }
      if (hits > 0) {
        const bonus = type.includes(words[words.length - 1]) ? 0.2 : 0;
        scored.push({ row, score: best + hits * 0.5 + bonus + joinedBonus });
      }
    }

    scored.sort((a, b) => b.score - a.score || (b.row.available - a.row.available));
    return scored.slice(0, limit).map((s) => s.row);
  }

  categories(): Array<{ product_type: string; count: number }> {
    return this.db
      .prepare(
        "SELECT product_type, COUNT(*) AS count FROM products WHERE product_type IS NOT NULL AND product_type != '' GROUP BY product_type ORDER BY count DESC LIMIT 60",
      )
      .all() as unknown as Array<{ product_type: string; count: number }>;
  }

  // ----------------------------------------------------------- calls ------
  createCall(call: CallRecord): void {
    this.db
      .prepare(
        `INSERT INTO calls (id, started_at, ended_at, duration_ms, caller_number, caller_name, status, mode, channel_id, bridge_id, tool_calls, error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        call.id,
        call.started_at,
        call.ended_at,
        call.duration_ms,
        call.caller_number,
        call.caller_name,
        call.status,
        call.mode,
        call.channel_id,
        call.bridge_id,
        call.tool_calls,
        call.error,
      );
  }

  updateCall(id: string, patch: Partial<CallRecord>): void {
    const keys = Object.keys(patch).filter((k) => k !== 'id');
    if (keys.length === 0) return;
    const setSql = keys.map((k) => `${k} = ?`).join(', ');
    const values = keys.map((k) => (patch as Record<string, unknown>)[k] as string | number | null);
    this.db.prepare(`UPDATE calls SET ${setSql} WHERE id = ?`).run(...values, id);
  }

  addMessage(callId: string, role: string, text: string | null, toolName?: string | null): void {
    try {
      this.db
        .prepare('INSERT INTO call_messages(call_id, ts, role, text, tool_name) VALUES(?, ?, ?, ?, ?)')
        .run(callId, new Date().toISOString(), role, text, toolName ?? null);
    } catch (err) {
      // Npr. poziv još nije upisan (self-test) — transkript ne smije srušiti poziv.
      log.warn(`Transkript nije upisan za ${callId}: ${(err as Error).message}`);
    }
  }

  /**
   * Dodaj tekst u transkript, bez cijepanja na fragmente.
   *
   * Ranije je svakih 2,5 s nastajala nova poruka ("Sekund, provjeravam." | "U ponudi imamo…" |
   * "pet maraka."), pa je transkript bio nečitljiv. Sada se nastavlja zadnja poruka istog
   * govornika ako nije starija od `maxGapMs`.
   */
  appendMessage(callId: string, role: string, text: string, maxGapMs = 30_000): void {
    const clean = text.trim();
    if (!clean) return;
    try {
      const last = this.db
        .prepare(
          'SELECT id, role, text, ts FROM call_messages WHERE call_id = ? AND role != ? ORDER BY id DESC LIMIT 1',
        )
        .get(callId, 'tool') as { id: number; role: string; text: string | null; ts: string } | undefined;

      const fresh = last ? Date.now() - Date.parse(last.ts) < maxGapMs : false;
      if (last && last.role === role && fresh) {
        const sep = (last.text ?? '').endsWith(' ') ? '' : ' ';
        this.db
          .prepare('UPDATE call_messages SET text = ?, ts = ? WHERE id = ?')
          .run(`${last.text ?? ''}${sep}${clean}`, new Date().toISOString(), last.id);
        return;
      }
      this.addMessage(callId, role, clean);
    } catch (err) {
      log.warn(`Transkript nije dopunjen za ${callId}: ${(err as Error).message}`);
    }
  }

  /** Prepii zadnju korisnikovu poruku tačnim transkriptom (iz STT-a). */
  replaceLastUserMessage(callId: string, text: string): boolean {
    const clean = text.trim();
    if (!clean) return false;
    try {
      const row = this.db
        .prepare("SELECT id FROM call_messages WHERE call_id = ? AND role = 'user' ORDER BY id DESC LIMIT 1")
        .get(callId) as { id: number } | undefined;
      if (!row) return false;
      this.db.prepare('UPDATE call_messages SET text = ? WHERE id = ?').run(clean, row.id);
      return true;
    } catch {
      return false;
    }
  }

  listCalls(limit = 50, offset = 0): CallRecord[] {
    return this.db
      .prepare('SELECT * FROM calls ORDER BY started_at DESC LIMIT ? OFFSET ?')
      .all(limit, offset) as unknown as CallRecord[];
  }

  getCall(id: string): { call: CallRecord; messages: MessageRecord[] } | null {
    const call = this.db.prepare('SELECT * FROM calls WHERE id = ?').get(id) as CallRecord | undefined;
    if (!call) return null;
    const messages = this.db
      .prepare('SELECT * FROM call_messages WHERE call_id = ? ORDER BY id ASC')
      .all(id) as unknown as MessageRecord[];
    return { call, messages };
  }

  callStats(): { total: number; today: number; avgDurationMs: number } {
    const total = this.db.prepare('SELECT COUNT(*) AS c FROM calls').get() as { c: number };
    const today = this.db
      .prepare("SELECT COUNT(*) AS c FROM calls WHERE date(started_at) = date('now')")
      .get() as { c: number };
    const avg = this.db
      .prepare('SELECT AVG(duration_ms) AS a FROM calls WHERE duration_ms IS NOT NULL')
      .get() as { a: number | null };
    return { total: total?.c ?? 0, today: today?.c ?? 0, avgDurationMs: Math.round(avg?.a ?? 0) };
  }

  pruneOldCalls(days: number): number {
    if (days <= 0) return 0;
    const res = this.db
      .prepare("DELETE FROM calls WHERE started_at < datetime('now', ?)")
      .run(`-${Math.floor(days)} days`);
    return Number(res.changes ?? 0);
  }

  /** Pozivi koji su ostali "active" nakon pada gateway-a. */
  closeStaleCalls(): void {
    this.db
      .prepare(
        "UPDATE calls SET status = 'interrupted', ended_at = ?, error = COALESCE(error, 'Gateway restartovan tokom poziva') WHERE status = 'active'",
      )
      .run(new Date().toISOString());
  }
}

// ---------------------------------------------------------------- helpers ---

export function stripDiacritics(s: string): string {
  return s
    .replace(/č/g, 'c')
    .replace(/ć/g, 'c')
    .replace(/š/g, 's')
    .replace(/ž/g, 'z')
    .replace(/đ/g, 'd')
    .replace(/Č/g, 'C')
    .replace(/Ć/g, 'C')
    .replace(/Š/g, 'S')
    .replace(/Ž/g, 'Z')
    .replace(/Đ/g, 'D');
}

const STOPWORDS = new Set([
  'i', 'u', 'na', 'sa', 'za', 'od', 'do', 'je', 'su', 'li', 'se', 'da', 'ne', 'mi', 'vi', 'ja',
  'koji', 'koja', 'koje', 'koje', 'ili', 'ali', 'pa', 'te', 'iz', 'po', 'pri', 'kod', 'bi', 'bih',
  'imate', 'imam', 'trazim', 'trazite', 'zelim', 'zelite', 'treba', 'trebam', 'interesuje',
  'molim', 'vas', 'vase', 'vasa', 'mogu', 'mozete', 'li', 'sto', 'šta', 'sta', 'kako', 'koliko',
  'the', 'a', 'an', 'of', 'for', 'with', 'and',
]);

/**
 * Bosanski sinonimi / varijante koje se često čuju na telefonu.
 * Ključ je ono što kupac kaže, vrijednost je oblik koji postoji u katalogu
 * (FTS prefiks-pretraga pokriva ostale nastavke).
 */
const SYNONYMS: Record<string, string> = {
  bela: 'bijel', bele: 'bijel', beli: 'bijel', bijelo: 'bijel', bijeli: 'bijel', bijele: 'bijel',
  crna: 'crn', crne: 'crn', crni: 'crn',
  siva: 'siv', sive: 'siv', sivi: 'siv',
  plava: 'plav', plave: 'plav', plavi: 'plav',
  zelena: 'zelen', zelene: 'zelen', zeleni: 'zelen',
  braon: 'smed', braonja: 'smed', smedja: 'smed', smedje: 'smed', smedji: 'smed',
  televizor: 'tv', televizora: 'tv', televizori: 'tv', televizore: 'tv',
  kauc: 'sofa', kauce: 'sofa', fotelja: 'fotelj', fotelje: 'fotelj',
  ormara: 'ormar', ormari: 'ormar', ormaric: 'ormaric',
  frizider: 'frizider', frizidera: 'frizider',
  vesmasina: 'masina', 'ves mašina': 'masina',
  grejalica: 'grijalica', grejalice: 'grijalica', grijalice: 'grijalica',
  stolica: 'stolic', stolice: 'stolic', stolicu: 'stolic', stolicama: 'stolic',
  stolova: 'sto', stolove: 'sto', stolom: 'sto',
  komode: 'komod', komodu: 'komod', komoda: 'komod',
  garnitura: 'garnitur', garniture: 'garnitur', garnituru: 'garnitur',
  klima: 'klima', kilim: 'klima', tepih: 'tepih',
};

export function tokenize(text: string): string[] {
  return stripDiacritics(text.toLowerCase())
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .map((t) => SYNONYMS[t] ?? t);
}

function trigrams(s: string): Set<string> {
  const padded = `  ${s}  `;
  const out = new Set<string>();
  for (let i = 0; i < padded.length - 2; i++) out.add(padded.slice(i, i + 3));
  return out;
}

/** Levenshtein sličnost 0..1 (1 = identično) — hvata zamjene slova i umetanja. */
export function levenshteinSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 4) return 0; // previše različite dužine — nije kandidat
  const prev = new Array<number>(n + 1);
  const cur = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = cur[j];
  }
  return 1 - prev[n] / Math.max(m, n);
}

/** Jaccard sličnost na trigramima (0..1). */
export function trigramSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const ta = trigrams(a);
  const tb = trigrams(b);
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  const union = ta.size + tb.size - inter;
  return union === 0 ? 0 : inter / union;
}

export function buildFtsQuery(text: string): string | null {
  const tokens = tokenize(text).slice(0, 8);
  if (tokens.length === 0) return null;
  // prefiks-pretraga po tokenu (npr. "komod*" nalazi "komoda")
  return tokens.map((t) => `${t.replace(/"/g, '')}*`).join(' ');
}
