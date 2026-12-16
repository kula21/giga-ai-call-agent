/**
 * CALL SELF-TEST — provjera kompletnog pozivnog toka kroz gateway, BEZ softphone-a.
 *
 * Koristi Asterisk "Local" kanal koji ulazi u dialplan (ekstenzija 600) i time u
 * Stasis aplikaciju. Time se vježba isti kod kao za pravi SIP poziv:
 *   StasisStart -> answer -> bridge -> externalMedia -> RTP -> (echo/Gemini) -> RTP
 *
 * Zvuk u poziv ubacujemo ARI playback-om, jer Local kanal sam ne proizvodi audio.
 * (U stvarnom pozivu to radi softphone — odmah šalje tišinu/govor.)
 *
 * Pokretanje: bash scripts/selftest-call.sh
 */
import { loadConfig } from '../config/index.ts';
import { logger } from '../util/logger.ts';

const log = logger('selftest-call');
const cfg = loadConfig();
const ARI = cfg.ari.url;
const AUTH = `Basic ${Buffer.from(`${cfg.ari.username}:${cfg.ari.password}`).toString('base64')}`;
const GW = process.env.GATEWAY_PUBLIC_BASE_URL || `http://127.0.0.1:${cfg.http.port}`;

async function ari<T>(method: string, path: string): Promise<T> {
  const res = await fetch(`${ARI}${path}`, { method, headers: { Authorization: AUTH } });
  const text = await res.text();
  if (!res.ok) throw new Error(`ARI ${method} ${path} -> ${res.status} ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : undefined) as T;
}

async function gw<T>(path: string): Promise<T> {
  const res = await fetch(`${GW}${path}`);
  return (await res.json()) as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface ActiveResp {
  calls: Array<{
    id: string;
    phase: string;
    mode: string;
    metrics: { rtpIn: number; rtpOut: number; audioPath: string };
    error: string | null;
  }>;
}

async function main(): Promise<void> {
  log.info('1/5 Provjeravam gateway i Asterisk...');
  const status = await gw<{ gateway: { ok: boolean }; asterisk: { ariConnected: boolean } }>('/api/status');
  if (!status.asterisk.ariConnected) throw new Error('ARI nije spojen — pokreni Asterisk (scripts/ast-start.sh).');

  log.info('2/5 Pokrećem testni poziv: Local/600@local-phones -> Stasis');
  const channel = await ari<{ id: string }>(
    'POST',
    `/channels?endpoint=${encodeURIComponent('Local/600@local-phones')}&app=${cfg.ari.app}&appArgs=selftest-call&timeout=20`,
  );
  log.info(`   kanal: ${channel.id}`);

  await sleep(1500);
  let active = (await gw<ActiveResp>('/api/calls/active')).calls;
  if (active.length === 0) throw new Error('Gateway nije preuzeo poziv (nema aktivnih poziva).');
  log.info(`3/5 Gateway je preuzeo ${active.length} poziv(a): ${active.map((c) => `${c.id} (${c.mode}, ${c.phase})`).join(', ')}`);

  log.info('4/5 Ubacujem audio u poziv (ARI playback) i mjerim RTP...');
  // Asterisk "Local" kanal ima dvije noge (obje uđu u Stasis) pa audio može
  // završiti na bilo kojoj. Pokušavamo nekoliko puta dok ne vidimo RTP.
  let withAudio: ActiveResp['calls'] = [];
  for (let attempt = 1; attempt <= 3 && withAudio.length === 0; attempt++) {
    try {
      await ari('POST', `/channels/${encodeURIComponent(channel.id)}/play?media=sound:demo-congrats`);
    } catch {
      /* kanal možda već završen */
    }
    await sleep(2500);
    active = (await gw<ActiveResp>('/api/calls/active')).calls;
    withAudio = active.filter((c) => c.metrics.rtpIn > 0 || c.metrics.rtpOut > 0);
  }
  for (const c of active) {
    log.info(
      `   ${c.id}: faza=${c.phase} RTP in=${c.metrics.rtpIn} out=${c.metrics.rtpOut} audioPut=${c.metrics.audioPath}${
        c.error ? ` GREŠKA=${c.error}` : ''
      }`,
    );
  }

  log.info('5/5 Završavam poziv...');
  try {
    await ari('DELETE', `/channels/${encodeURIComponent(channel.id)}?reason=normal`);
  } catch {
    /* već završen */
  }
  await sleep(1500);

  const calls = await gw<{ calls: Array<{ id: string; status: string; duration_ms: number | null; mode: string }> }>(
    '/api/calls?limit=3',
  );
  log.info(`   Zadnji pozivi u bazi: ${calls.calls.map((c) => `${c.id} ${c.status} ${c.duration_ms ?? 0}ms`).join(' | ')}`);

  const ok = withAudio.length > 0;
  log.info(ok ? '✅ POZIVNI TOK RADI: gateway je preuzeo poziv i razmijenio RTP.' : '❌ POZIVNI TOK: nije bilo RTP saobraćaja.');
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  log.error(`Self-test pao: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
