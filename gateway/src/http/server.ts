/**
 * REST + WebSocket API za dashboard.
 * Nikad ne vraća tajne (API ključeve, lozinke) — samo "configured: true/false".
 */
import express from 'express';
import type { Request, Response } from 'express';
import { createServer, type Server } from 'node:http';
import { randomBytes } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import type { GatewayConfig } from '../config/index.ts';
import { getGeminiHealth } from '../gemini/health.ts';
import { publicView } from '../config/index.ts';
import { DEFAULT_ASSISTANT, type AssistantSettings } from '../config/defaults.ts';
import type { Store } from '../store/db.ts';
import type { AriClient } from '../ari/client.ts';
import type { CallManager } from '../calls/CallManager.ts';
import { syncCatalog } from '../products/gigaCatalog.ts';
import { classifyProduct } from '../products/catalogFilter.ts';
import { firebaseKey, pushCatalogMeta, pushProducts, pushSettings } from '../firebase/rtdb.ts';
import { generateTriggers } from '../gemini/ruleTriggers.ts';
import { GeminiLiveSession } from '../gemini/live.ts';
import { logger } from '../util/logger.ts';

const log = logger('http');

export interface HttpContext {
  cfg: GatewayConfig;
  store: Store;
  ari: AriClient;
  calls: CallManager;
  getSettings: () => AssistantSettings;
  startedAt: number;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return [];
  }
}

const SETTING_KEYS: Array<keyof AssistantSettings> = [
  'name',
  'companyName',
  'openingMessage',
  'language',
  'voice',
  'model',
  'systemPrompt',
  'promptVersion',
];

export async function startHttpServer(ctx: HttpContext): Promise<{ server: Server; close: () => Promise<void> }> {
  const { cfg, store, ari, calls } = ctx;
  const app = express();
  app.use(express.json({ limit: '256kb' }));
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  // ------------------------------------------------------------- health ----
  // ----------------------------------------------------------- login ------
  /** Šifra za ulaz u panel. Postavi DASHBOARD_PASSWORD u .env (default: 8730). */
  const dashboardPassword = process.env.DASHBOARD_PASSWORD || '8730';
  /** Aktivne sesije (token -> istek). Drži se u memoriji; restart = svi odjavljeni. */
  const sessions = new Map<string, number>();
  const SESSION_MS = 12 * 60 * 60 * 1000; // 12 h

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const password = String((req.body as { password?: string })?.password ?? '').trim();
    if (!password) {
      res.status(400).json({ ok: false, error: 'Unesite šifru.' });
      return;
    }
    if (password !== dashboardPassword) {
      log.warn('Neuspješan pokušaj prijave u panel.');
      res.status(401).json({ ok: false, error: 'Pogrešna šifra.' });
      return;
    }
    const token = randomBytes(24).toString('hex');
    sessions.set(token, Date.now() + SESSION_MS);
    log.info('Prijava u panel uspješna.');
    res.json({ ok: true, token, expiresAt: Date.now() + SESSION_MS });
  });

  app.get('/api/auth/check', (req: Request, res: Response) => {
    const token = String(req.query.token ?? '');
    const exp = sessions.get(token);
    const valid = Boolean(exp && exp > Date.now());
    if (!valid && token) sessions.delete(token);
    res.json({ ok: valid });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const token = String((req.body as { token?: string })?.token ?? '');
    if (token) sessions.delete(token);
    res.json({ ok: true });
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'giga-ai-voice-gateway',
      uptimeMs: Date.now() - ctx.startedAt,
      echoMode: cfg.echoMode || !cfg.gemini.apiKey,
    });
  });

  // ------------------------------------------------------------- status ----
  app.get('/api/status', async (_req: Request, res: Response) => {
    const ping = await ari.ping();
    let endpoints: Array<{ technology: string; resource: string; state: string }> = [];
    if (ping.ok) {
      try {
        endpoints = (await ari.listEndpoints()).map((e) => ({
          technology: e.technology,
          resource: e.resource,
          state: e.state,
        }));
      } catch {
        endpoints = [];
      }
    }
    const catalog = store.catalogStats();
    const callStats = store.callStats();
    const active = calls.activeSnapshots();

    res.json({
      gateway: {
        ok: true,
        uptimeMs: Date.now() - ctx.startedAt,
        version: '0.1.0',
        echoMode: cfg.echoMode || !cfg.gemini.apiKey,
        activeCalls: active.length,
        httpPort: cfg.http.port,
      },
      asterisk: {
        ariConnected: ari.state === 'connected',
        ariState: ari.state,
        ariUrl: cfg.ari.url,
        app: cfg.ari.app,
        version: ping.version ?? null,
        startupTime: ping.startup_time ?? null,
        error: ping.ok ? null : (ping.error ?? 'ARI nije dostupan'),
        endpoints,
        sipPort: Number(process.env.ASTERISK_SIP_PORT ?? 5160),
      },
      gemini: {
        ...publicView(cfg).gemini,
        // prikaži model koji se STVARNO koristi (baza > .env)
        model: ctx.getSettings().model || cfg.gemini.model,
        // zadnja greška koju je Google vratio (npr. nema kredita, ključ opozvan)
        lastError: getGeminiHealth().lastError,
        hint: getGeminiHealth().hint,
        errorAt: getGeminiHealth().at,
        state: cfg.gemini.apiKey ? 'configured' : 'missing-key',
        note: cfg.gemini.apiKey
          ? 'Ključ je postavljen. Status konekcije provjeri dugmetom "Test Gemini".'
          : 'GEMINI_API_KEY nije postavljen — pozivi rade u echo režimu.',
      },
      catalog: {
        products: catalog.products,
        categories: catalog.categories,
        lastSync: catalog.lastSync,
      },
      calls: { active, ...callStats },
      database: { ok: true },
      firebase: {
        enabled: cfg.firebase.enabled,
        configured: Boolean(cfg.firebase.enabled && cfg.firebase.databaseUrl),
        databaseUrl: cfg.firebase.databaseUrl || null,
        note: cfg.firebase.enabled
          ? 'RTDB prima samo namještaj i kućne potrepštine (bez tehnike i auto dijelova).'
          : 'Firebase je isključen — podaci su samo u lokalnom SQLite-u.',
      },
      privacy: cfg.privacy,
    });
  });

  // ------------------------------------------------------------- config ----
  app.get('/api/config', (_req: Request, res: Response) => {
    const settings = ctx.getSettings();
    res.json({
      settings,
      defaults: DEFAULT_ASSISTANT,
      runtime: publicView(cfg),
      availableVoices: [
        'Aoede', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Leda', 'Orus', 'Zephyr',
        'Autonoe', 'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina', 'Erinome',
        'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar', 'Alnilam', 'Schedar', 'Gacrux',
        'Pulcherrima', 'Achird', 'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat',
      ],
    });
  });

  app.put('/api/config', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: Record<string, string> = {};
    for (const key of SETTING_KEYS) {
      if (body[key] !== undefined) {
        const value = String(body[key]);
        if (value.length > 20000) {
          return res.status(400).json({ error: `Polje ${key} je predugo.` });
        }
        patch[key] = value;
      }
    }
    if (Object.keys(patch).length === 0) return res.status(400).json({ error: 'Nema polja za izmjenu.' });
    store.setSettings(patch);
    log.info(`Postavke asistentice izmijenjene: ${Object.keys(patch).join(', ')}`);
    res.json({ ok: true, settings: ctx.getSettings() });
  });

  app.post('/api/config/reset', (_req: Request, res: Response) => {
    const patch: Record<string, string> = {};
    for (const key of SETTING_KEYS) patch[key] = String(DEFAULT_ASSISTANT[key]);
    store.setSettings(patch);
    res.json({ ok: true, settings: ctx.getSettings() });
  });

  // -------------------------------------------------------------- calls ----
  app.get('/api/calls', (req: Request, res: Response) => {
    const limit = Math.min(Number(req.query.limit ?? 50) || 50, 200);
    const offset = Number(req.query.offset ?? 0) || 0;
    res.json({ calls: store.listCalls(limit, offset), stats: store.callStats() });
  });

  app.get('/api/calls/active', (_req: Request, res: Response) => {
    res.json({ calls: calls.activeSnapshots() });
  });

  app.get('/api/calls/:id', (req: Request, res: Response) => {
    const found = store.getCall(req.params.id);
    if (!found) return res.status(404).json({ error: 'Poziv nije pronađen.' });
    res.json(found);
  });

  app.post('/api/calls/:id/hangup', async (req: Request, res: Response) => {
    const ok = await calls.hangup(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Aktivan poziv nije pronađen.' });
    res.json({ ok: true });
  });

  /** Testni izlazni poziv: Asterisk zove softphone i spaja ga na AI. */
  app.post('/api/calls/originate', async (req: Request, res: Response) => {
    const extension = String((req.body ?? {}).extension ?? '').trim();
    if (!/^[0-9]{3,6}$/.test(extension)) {
      return res.status(400).json({ error: 'Ekstenzija mora biti broj (npr. 1001).' });
    }
    try {
      const channelId = await calls.originate(`PJSIP/${extension}`);
      res.json({ ok: true, channelId });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ----------------------------------------------------------- products ----
  app.get('/api/products', (req: Request, res: Response) => {
    const q = (req.query.q as string | undefined)?.trim();
    const limit = Math.min(Number(req.query.limit ?? 30) || 30, 200);
    const offset = Number(req.query.offset ?? 0) || 0;
    const rows = q
      ? store.searchProducts({ query: q, limit })
      : store.listProducts(limit, offset);
    res.json({ products: rows, stats: store.catalogStats() });
  });

  app.get('/api/products/categories', (_req: Request, res: Response) => {
    res.json({ categories: store.categories() });
  });

  app.get('/api/products/:id', (req: Request, res: Response) => {
    const row = store.getProduct({ id: Number(req.params.id) }) ?? store.getProduct({ handle: req.params.id });
    if (!row) return res.status(404).json({ error: 'Proizvod nije pronađen.' });
    res.json({ product: row });
  });

  let syncInProgress = false;
  // ------------------------------------------------------- ai pravila ----

  /**
   * Zaštita za naša slova (č/ć/š/ž/đ).
   * Ako je tekst prošao kroz pogrešno kodiranje, naša slova se pretvore u
   * "replacement" znak U+FFFD. Takav tekst se NE prima — bolje odbiti nego
   * pustiti AI-ju da izgovara pokvarene riječi.
   */
  const hasBrokenEncoding = (...texts: Array<string | undefined>): boolean =>
    texts.some((t) => typeof t === 'string' && t.includes('\uFFFD'));

  const BROKEN_TEXT_ERROR =
    'Tekst sadrži pokvarena slova (č/ć/š/ž/đ nijesu ispravno prenesena). ' +
    'Upišite pravilo direktno u dashboard (Pravila za AI) — tamo naša slova rade ispravno.';

  app.get('/api/rules', (_req: Request, res: Response) => {
    res.json({ rules: store.listRules(false) });
  });

  app.post('/api/rules', async (req: Request, res: Response) => {
    const body = req.body as { title?: string; triggers?: string; answer?: string; priority?: number; enabled?: boolean };
    if (!body?.title?.trim() || !body?.answer?.trim()) {
      res.status(400).json({ ok: false, error: 'Naziv i tekst pravila su obavezni.' });
      return;
    }
    if (hasBrokenEncoding(body.title, body.answer, body.triggers)) {
      res.status(400).json({ ok: false, error: BROKEN_TEXT_ERROR });
      return;
    }
    // Okidače ne piše čovjek — ako ih nema, generiše ih AI iz teksta pravila.
    let triggers = (body.triggers ?? '').trim();
    if (!triggers && cfg.gemini.apiKey) {
      triggers = await generateTriggers({ title: body.title, answer: body.answer }, cfg.gemini.apiKey);
    }
    const rule = store.createRule({
      title: body.title,
      triggers,
      answer: body.answer,
      priority: Number(body.priority ?? 0),
      enabled: body.enabled !== false,
    });
    log.info(`Novo pravilo #${rule.id}: ${rule.title}`);
    res.json({ ok: true, rule });
  });

  /** Ponovo izračunaj okidače (AI) za jedno pravilo ili za sva. */
  app.post('/api/rules/regenerate', async (req: Request, res: Response) => {
    if (!cfg.gemini.apiKey) {
      res.status(400).json({ ok: false, error: 'GEMINI_API_KEY nije postavljen.' });
      return;
    }
    const body = req.body as { id?: number };
    const targets = body?.id ? [store.getRule(Number(body.id))].filter(Boolean) : store.listRules(false);
    let updated = 0;
    for (const rule of targets) {
      if (!rule) continue;
      const triggers = await generateTriggers({ title: rule.title, answer: rule.answer }, cfg.gemini.apiKey);
      if (triggers) {
        store.updateRule(rule.id, { triggers });
        updated++;
      }
    }
    res.json({ ok: true, updated });
  });

  app.put('/api/rules/:id', async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const body = req.body as { title?: string; triggers?: string; answer?: string; priority?: number; enabled?: boolean };
    if (hasBrokenEncoding(body.title, body.answer, body.triggers)) {
      res.status(400).json({ ok: false, error: BROKEN_TEXT_ERROR });
      return;
    }
    // Ako je tekst pravila izmijenjen a okidači nisu ručno zadati — obnovi ih.
    const current = store.getRule(id);
    let triggers = body.triggers;
    if (current && !triggers && body.answer && body.answer !== current.answer && cfg.gemini.apiKey) {
      triggers = await generateTriggers({ title: body.title ?? current.title, answer: body.answer }, cfg.gemini.apiKey);
    }
    const rule = store.updateRule(id, {
      title: body.title,
      triggers: triggers ?? undefined,
      answer: body.answer,
      priority: body.priority !== undefined ? Number(body.priority) : undefined,
      enabled: body.enabled,
    });
    if (!rule) {
      res.status(404).json({ ok: false, error: 'Pravilo nije nađeno.' });
      return;
    }
    res.json({ ok: true, rule });
  });

  app.delete('/api/rules/:id', (req: Request, res: Response) => {
    const ok = store.deleteRule(Number(req.params.id));
    if (!ok) {
      res.status(404).json({ ok: false, error: 'Pravilo nije nađeno.' });
      return;
    }
    res.json({ ok: true });
  });

  /** Test: koja bi pravila reagovala na datu rečenicu kupca. */
  app.post('/api/rules/test', (req: Request, res: Response) => {
    const text = String((req.body as { text?: string })?.text ?? '');
    const matched = store.matchRules(text);
    res.json({ text, matched: matched.map((r) => ({ id: r.id, title: r.title })) });
  });

  // ------------------------------------------------------- narudzbe ------
  app.get('/api/orders', (req: Request, res: Response) => {
    const status = req.query.status ? String(req.query.status) : undefined;
    const limit = Math.min(Number(req.query.limit ?? 200) || 200, 1000);
    const orders = store.listOrders(limit, status).map((o) => ({
      ...o,
      proizvodi: safeJson(o.proizvodi),
    }));
    res.json({ orders, stats: store.orderStats() });
  });

  app.get('/api/orders/:id', (req: Request, res: Response) => {
    const order = store.getOrder(Number(req.params.id));
    if (!order) {
      res.status(404).json({ ok: false, error: 'Narudžba nije nađena.' });
      return;
    }
    res.json({ order: { ...order, proizvodi: safeJson(order.proizvodi) } });
  });

  app.put('/api/orders/:id/status', (req: Request, res: Response) => {
    const status = String((req.body as { status?: string })?.status ?? '');
    if (!['novo', 'obradeno', 'otkazano'].includes(status)) {
      res.status(400).json({ ok: false, error: 'Status mora biti: novo, obradeno ili otkazano.' });
      return;
    }
    const order = store.updateOrderStatus(Number(req.params.id), status);
    if (!order) {
      res.status(404).json({ ok: false, error: 'Narudžba nije nađena.' });
      return;
    }
    res.json({ ok: true, order: { ...order, proizvodi: safeJson(order.proizvodi) } });
  });

  app.delete('/api/orders/:id', (req: Request, res: Response) => {
    const ok = store.deleteOrder(Number(req.params.id));
    if (!ok) {
      res.status(404).json({ ok: false, error: 'Narudžba nije nađena.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/firebase/sync', async (_req: Request, res: Response) => {
    if (!cfg.firebase.enabled || !cfg.firebase.databaseUrl) {
      res.status(400).json({ ok: false, error: 'Firebase nije konfigurisan (FIREBASE_ENABLED / FIREBASE_DATABASE_URL).' });
      return;
    }
    try {
      const rtdb = { databaseUrl: cfg.firebase.databaseUrl, secret: cfg.firebase.secret || undefined };
      const rows = store.listProducts(100_000);
      const products: Record<string, unknown> = {};
      let excluded = 0;
      for (const r of rows) {
        if (!classifyProduct({ title: r.title, product_type: r.product_type }).keep) {
          excluded++;
          continue;
        }
        products[firebaseKey(r.handle || r.title)] = {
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
      const sent = await pushProducts(rtdb, products as never, 150);
      await pushCatalogMeta(rtdb, {
        count: sent,
        source: rows[0]?.source_url ?? '',
        syncedAt: new Date().toISOString(),
        filter: 'samo namještaj i kućne potrepštine (bez tehnike i auto dijelova)',
        excluded,
      });
      const s = ctx.getSettings();
      await pushSettings(rtdb, {
        name: s.name,
        companyName: s.companyName,
        openingMessage: s.openingMessage,
        voice: s.voice,
        model: s.model,
        language: s.language,
      });
      log.info(`Firebase sync: ${sent} proizvoda (preskočeno ${excluded}).`);
      res.json({ ok: true, sent, excluded });
    } catch (e) {
      log.error(`Firebase sync nije uspio: ${(e as Error).message}`);
      res.status(500).json({ ok: false, error: (e as Error).message });
    }
  });

  app.post('/api/products/sync', async (_req: Request, res: Response) => {
    if (syncInProgress) return res.status(409).json({ error: 'Sinhronizacija je već u toku.' });
    syncInProgress = true;
    try {
      const result = await syncCatalog(store, cfg.catalog);
      res.status(result.ok ? 200 : 502).json(result);
    } finally {
      syncInProgress = false;
    }
  });

  // -------------------------------------------------------- knowledge ------
  app.get('/api/knowledge', async (_req: Request, res: Response) => {
    try {
      const { readFile } = await import('node:fs/promises');
      const { join } = await import('node:path');
      const raw = await readFile(join(cfg.projectRoot, 'data', 'knowledge.json'), 'utf8');
      res.json(JSON.parse(raw));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ----------------------------------------------------- gemini test -------
  app.post('/api/gemini/test', async (_req: Request, res: Response) => {
    if (!cfg.gemini.apiKey) {
      return res.status(400).json({ ok: false, error: 'GEMINI_API_KEY nije postavljen u .env' });
    }
    const settings = ctx.getSettings();
    const started = Date.now();
    try {
      const session = await GeminiLiveSession.connect({
        apiKey: cfg.gemini.apiKey,
        model: settings.model || cfg.gemini.model,
        voice: settings.voice || cfg.gemini.voice,
        temperature: cfg.gemini.temperature,
        systemPrompt: 'Test konekcije. Odgovori jednom riječju.',
        inputTranscription: false,
        outputTranscription: false,
        tools: [],
        outputSampleRate: cfg.audio.geminiOutRate,
        callbacks: { onAudio: () => {} },
      });
      const state = session.state;
      session.close();
      res.json({ ok: state === 'open' || state === 'closed', state, model: settings.model, latencyMs: Date.now() - started });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: (err as Error).message,
        hint: 'Provjeri GEMINI_API_KEY i GEMINI_LIVE_MODEL u .env (model mora podržavati Live API).',
      });
    }
  });

  // --------------------------------------------------------------- 404 -----
  app.use((_req: Request, res: Response) => res.status(404).json({ error: 'Nepoznata ruta.' }));

  // ------------------------------------------------------------- WS live ---
  const server = createServer(app);
  const wss = new WebSocketServer({ server, path: '/api/live' });
  const clients = new Set<WebSocket>();

  const broadcast = (type: string, payload: unknown): void => {
    const data = JSON.stringify({ type, payload, at: new Date().toISOString() });
    for (const client of clients) {
      if (client.readyState === WebSocket.OPEN) client.send(data);
    }
  };

  wss.on('connection', (socket: WebSocket) => {
    clients.add(socket);
    socket.send(JSON.stringify({ type: 'hello', payload: { activeCalls: calls.activeSnapshots() } }));
    socket.on('close', () => clients.delete(socket));
    socket.on('error', () => clients.delete(socket));
  });

  calls.on('started', (snap) => broadcast('call.started', snap));
  calls.on('update', (snap) => broadcast('call.update', snap));
  calls.on('ended', (info) => broadcast('call.ended', info));
  calls.on('transcript', (msg) => broadcast('call.transcript', msg));
  calls.on('tool', (msg) => broadcast('call.tool', msg));
  calls.on('interrupted', (msg) => broadcast('call.interrupted', msg));
  calls.on('transfer', (msg) => broadcast('call.transfer', msg));
  calls.on('level', (msg) => broadcast('call.level', msg));

  await new Promise<void>((resolve) => server.listen(cfg.http.port, cfg.http.bind, () => resolve()));
  log.info(`Dashboard API: http://${cfg.http.bind}:${cfg.http.port}/api/status (WS /api/live)`);

  return {
    server,
    close: async () => {
      for (const client of clients) client.close();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
